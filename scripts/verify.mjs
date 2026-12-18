import { expandStyles } from './model-v3.mjs'
import { indexBy } from './v3-checks.mjs'
import { validateOcrNameCatalog } from './ocr-names.mjs'
import { itemImageAliases } from './item-catalog.mjs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { validateActivityResource } from './validate-activities.mjs'
import { validateActivityCatalog, ACTIVITY_CAPABILITIES } from './activity-model.mjs'
import { buildEventBundles, bundleItemCatalog, validateBundleArtwork, validateEventBundles } from './event-bundles.mjs'
import { validateI18n } from './i18n.mjs'
import { validateActivityArchive } from './activity-archive.mjs'
import { validateShinyStacking } from './shiny-stacking.mjs'
import { validateSkillResources } from './validate-skill-resources.mjs'
import { validateSleepLottery } from './validate-sleep-lottery.mjs'
import { validateIdImages } from './id-images.mjs'
import { UNIFIED_CATALOG_CAPABILITY, validatePokemonCatalog } from './catalog-model.mjs'
const root = path.resolve(process.argv[2] || path.join(import.meta.dirname, '../dist'))
const api = process.env.RESOURCE_API_VERSION || '3'
if (!['1', '2', '3'].includes(api)) throw new Error('Invalid resource API version')
const context = process.env.RESOURCE_CONTEXT || 'prod'
if (!['prod', 'test'].includes(context)) throw new Error('Invalid context')
const manifest = JSON.parse(await fs.readFile(path.join(root, context, `resources/v${api}/manifest.json`), 'utf8'))
if (manifest.schemaVersion !== 1 || manifest.contract !== `sleepast-data-v${api}` || manifest.clientMajor !== 2) throw new Error('Invalid contract')
if (api !== '1' && (manifest.activityModelVersion !== 2 || !Array.isArray(manifest.requiredCapabilities) || !manifest.requiredCapabilities.every(capability => capability === UNIFIED_CATALOG_CAPABILITY || api === '3' && capability === 'catalog-ids-v3' || ACTIVITY_CAPABILITIES.includes(capability)))) throw new Error('Invalid activity model version')
const prefix = `/${context}/resources/v${api}/releases/${manifest.version}/`
const sourceRoot = path.resolve(import.meta.dirname, '..')
let reused = { files: [] }
try { reused = JSON.parse(await fs.readFile(path.join(root, context, `resources/v${api}/reused-assets.json`), 'utf8')) }
catch (error) { if (error.code !== 'ENOENT') throw error }
if (reused.files.length && (reused.schemaVersion !== 1 || reused.context !== context || reused.version !== manifest.version)) throw Error('Invalid image reuse contract')
if (!manifest.data.path.startsWith(prefix) || manifest.data.path.includes('..') || manifest.data.path.includes('\\')) throw Error('Invalid data path')
const payload = await fs.readFile(path.join(root, manifest.data.path.slice(1)))
if (payload.length !== manifest.data.bytes || createHash('sha256').update(payload).digest('hex') !== manifest.data.sha256) throw Error('Invalid resource data')
const data = JSON.parse(payload)
if (api === '3') {
  if (!manifest.requiredCapabilities.includes('catalog-ids-v3') || data['meta.json'].modelV3?.version !== 3) throw Error('Missing V3 catalog')
  expandStyles(data, data['meta.json'].modelV3, indexBy(data['pokedex.json'], 'pokemon'))
}
const aliases = itemImageAliases(data)
const reusedByPath = new Map()
for (const item of reused.files) {
  const asset = manifest.assets[item.asset]
  if (!asset || asset.path !== item.path || asset.bytes !== item.bytes || asset.sha256 !== item.sha256
    || reusedByPath.has(item.path) || !item.path.startsWith(prefix)
    || !new RegExp('^/' + context + '/resources/v' + api + '/releases/\\d+\\.\\d+\\.\\d+(?:\\.\\d+)?/').test(item.source)
    || /[\\?#%]/.test(item.source) || item.source.split('/').includes('..') || item.source === item.path) throw Error('Invalid reused image')
  const roots = [['images/', 'src/assets/imgs/'], ['items/', 'public/items/'], ['sprites/', 'public/sprites/']]
  const mapping = roots.find(([key]) => item.asset.startsWith(key))
  if (!mapping || item.asset.split('/').includes('..') || /[\\?#%]/.test(item.asset)) throw Error('Invalid image source')
  const local = path.resolve(sourceRoot, mapping[1], (aliases.get(item.asset) ?? item.asset).slice(mapping[0].length))
  if (!local.startsWith(path.resolve(sourceRoot, mapping[1]) + path.sep)) throw Error('Invalid image source')
  reusedByPath.set(item.path, local)
}
for (const item of Object.values(manifest.assets)) {
  if (!item.path.startsWith(prefix) || item.path.includes('..') || item.path.includes('\\')) throw new Error('Invalid resource path')
  let bytes
  try { bytes = await fs.readFile(path.join(root, item.path.slice(1))) }
  catch (error) {
    if (error.code !== 'ENOENT' || !reusedByPath.has(item.path)) throw error
    bytes = await fs.readFile(reusedByPath.get(item.path))
  }
  if (bytes.length !== item.bytes || createHash('sha256').update(bytes).digest('hex') !== item.sha256) throw new Error(`Invalid resource: ${item.path}`)
}

const mainSkillModelVersion = api !== '1' ? manifest.mainSkillModelVersion ?? 1 : 1
if (data['skill-tables.json'].modules.mainSkills.execution.schemaVersion !== mainSkillModelVersion) throw new Error('Invalid main skill model version')
validateSkillResources(data, mainSkillModelVersion)
validatePokemonCatalog(data, manifest.requiredCapabilities ?? [])
if (api !== '1' && data['sleep-last-roll-source.json']?.raeFiller !== undefined) validateSleepLottery(data)
validateIdImages(data, manifest.assets)
if (manifest.files.length !== 43 || manifest.files.slice().sort().join() !== Object.keys(data).sort().join()) throw new Error('Incomplete data bundle')
if (api === '1') validateActivityResource(data)
else {
  if (data['activities.json'].schemaVersion !== 2) throw new Error('v2 requires activity schema 2')
  validateActivityCatalog(data['activities.json'], data)
  if (JSON.stringify(manifest.requiredCapabilities.filter(key => key !== UNIFIED_CATALOG_CAPABILITY && key !== 'catalog-ids-v3')) !== JSON.stringify(data['activities.json'].requiredCapabilities)) throw new Error('Manifest and activity capabilities differ')
}
validateOcrNameCatalog(data)
validateEventBundles(data['meta.json'].eventBundles)
const bundleItems = bundleItemCatalog(data)
const bundleTextPairs = data['compatibility-maps.json'].modules.text.PAIR
const announcedPokemon = data['meta.json'].announcedContent?.pokemon ?? []
const pokemonCatalog = api === '1' ? JSON.parse(await fs.readFile(path.join(sourceRoot, 'src/data/pokedex.json'), 'utf8')) : data['pokedex.json']
validateBundleArtwork(data['meta.json'].eventBundles, pokemonCatalog, manifest.assets, bundleItems, announcedPokemon)
if (api !== '1') {
  validateI18n(data['meta.json'].i18n)
  validateActivityArchive(data['meta.json'].activityArchive, data)
  validateShinyStacking(data['meta.json'].shinyStacking, data)
  const archive = data['meta.json'].archivedEventBundles
  validateBundleArtwork(archive, data['pokedex.json'], manifest.assets, [], announcedPokemon)
  const eventIds = new Set([...data['activities.json'].activities, ...data['meta.json'].activityArchive.events].map(event => event.id))
  const rebuilt = buildEventBundles(archive, bundleItems, bundleTextPairs, true)
  if (JSON.stringify(archive) !== JSON.stringify(rebuilt) || archive.bundles.some(bundle => !eventIds.has(bundle.eventId))) {
    throw Error('Invalid archived bundle references or precomputed valuations')
  }
}
const rebuiltBundles = buildEventBundles(data['meta.json'].eventBundles, bundleItems, bundleTextPairs)
if (JSON.stringify(rebuiltBundles) !== JSON.stringify(data['meta.json'].eventBundles)) throw Error('Invalid bundle item references or precomputed valuations')
console.log(`Verified ${manifest.version}: data and all ${Object.keys(manifest.assets).length} images`)

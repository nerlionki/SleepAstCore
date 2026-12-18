import { missionCatalog } from './model-v3.mjs'
import { readFile, readdir } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { projectModel, statistics, catalog } from './model-v3.mjs'
import { validateActivityCatalog } from './activity-model.mjs'
import { installProductionRankings } from './production-rankings.mjs'
import { installItemCatalog } from './item-catalog.mjs'
import { validateSkillResources } from './validate-skill-resources.mjs'
import { validateSleepLottery } from './validate-sleep-lottery.mjs'

const dir = new URL('../src/data/',import.meta.url)
const data = {}
for (const name of await readdir(dir)) if (name.endsWith('.json')) data[name] = JSON.parse(await readFile(new URL(name,dir),'utf8'))
const source = data['activities.json']
await projectModel(data,'3')
validateActivityCatalog(data['activities.json'],data)
await installProductionRankings(data,process.env.RESOURCE_CONTEXT ?? 'prod')
installItemCatalog(data)
validateSkillResources(data)
validateSleepLottery(data)
const missions = await missionCatalog(data)
const archive = await catalog('activity-archive')
const releases = new Map(data['pokedex.json'].map(row => [row.id, row.availableFrom]))
const coverage = source.activities.map(e => {
  const activity = data['activities.json'].activities.find(row => row.id === e.id)
  const details = archive.events.find(row => row.id === e.id)
  return {
    id: e.id, source: activity.source, period: [activity.startsOn, activity.endsOn],
    rules: [e, ...e.phases ?? []].flatMap(window => window.rules.map(rule => rule.id)),
    features: (e.features ?? []).map(f => ({ id:f.id, status:f.status })),
    evidence: e.sources ?? details.sources,
    opens: Object.fromEntries([activity, ...activity.phases ?? []].flatMap(window => window.rules).flatMap(r => r.target?.pokemonIds ?? []).filter(id => releases.get(id)).map(id => [id,releases.get(id)])),
  }
})

// Optional normalized candidate files. Missing source rows never delete confirmed records.
const changes = []
// Keep matching evidence too: disagreement is meaningful even if one
// source exactly matches the current catalog.
const candidates = new Map()
const unmapped = []
function* fields(old, next, prefix = '') {
  for (const [key, value] of Object.entries(next)) {
    const path = prefix ? prefix + '.' + key : key
    const previous = old?.[key]
    if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length)
      yield* fields(previous, value, path)
    else yield { field: path, previous, value }
  }
}
for (const file of process.argv.slice(2)) {
  const { source, checkedAt, tables, version, effectiveFrom, effectiveTo, confirmation, mappings = {} } = JSON.parse(await readFile(file,'utf8'))
  const provenance = { source, checkedAt, version, effectiveFrom, effectiveTo, confirmation: confirmation ?? 'unverified' }
  if (!source || !Number.isFinite(Date.parse(checkedAt)) || !tables) throw Error('Expected source, checkedAt and tables')
  for (const [table, rows] of Object.entries(tables)) {
    const current = table === 'activities' ? data['activities.json'].activities
      : table === 'skills' ? data['skill-tables.json'].modules.mainSkills.MAIN_SKILLS : data[table + '.json']
    if (!Array.isArray(current) || !Array.isArray(rows)) throw Error('Unknown table ' + table)
    const ids = new Set()
    const catalog = new Map(current.map(item => [item.id,item]))
    for (const input of rows) {
      const { externalId, ...row } = input
      if (externalId != null) {
        const mapping = mappings[table]
        const mapped = mapping && Object.hasOwn(mapping, externalId) ? mapping[externalId] : undefined
        if (!mapped?.verified || !catalog.has(mapped.id) || (row.id != null && row.id !== mapped.id)) {
          unmapped.push({ ...provenance, table, externalId, id: row.id, status: 'unverified', action:'retain' })
          continue
        }
        row.id = mapped.id
      }
      const old = catalog.get(row.id)
      const known = row.id != null && row.id !== ''
      const status = !known ? 'unverified' : ids.has(row.id) ? 'conflict' : !old ? 'added' : 'changed'
      ids.add(row.id)
      for (const {field, value:next, previous} of fields(old, row)) {
        if (known && field !== 'id') {
          const key = JSON.stringify([table, row.id, field])
          if (!candidates.has(key)) candidates.set(key, { table, id:row.id, field, previous, evidence:[] })
          candidates.get(key).evidence.push({ ...provenance, externalId, value:next })
        }
        if (status === 'changed' && isDeepStrictEqual(previous,next)) continue
        changes.push({...provenance,externalId,table,id:row.id,field,status,previous,next,
          scope:['name','summary','detail','imageFile'].includes(field) ? 'display' : 'review',action:'manual-review'})
      }
    }
    for (const row of current) if (!ids.has(row.id)) changes.push({...provenance,table,id:row.id,status:'missing',action:'retain'})
  }
}
const conflicts = [...candidates.values()]
  .filter(({ evidence }) => evidence.some(item => !isDeepStrictEqual(item.value, evidence[0].value)))
  .map(record => ({ ...record, action:'manual-review' }))
const summary = {}
for (const row of [...changes,...unmapped]) summary[row.status] = (summary[row.status] ?? 0) + 1
summary.crossSourceConflicts = conflicts.length
console.log(JSON.stringify({statistics:statistics(data),missions,coverage,summary,unmapped,changes,conflicts},null,2))


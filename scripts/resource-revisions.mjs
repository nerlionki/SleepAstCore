import { createHash } from 'node:crypto'
export function revisions(data, execution = {}) {
  const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
  const files = Object.fromEntries(Object.keys(data).sort().map(key => [key,hash(data[key])]))
  // Metadata contains presentation text as well as rules. Keep every
  // non-display field in the common dependency set.
  const { i18n, translations, statistics, ...runtimeMeta } = data['meta.json']
  const common = ['runtime-parameters','rule-parameters','rule-catalogs','client-defaults','runtime-contracts','compatibility-maps','calc-tables']
  const dependencies = new Set()
  const group = (...names) => hash([...common,...names].map(n => {
    dependencies.add(n + '.json')
    if (!files[n + '.json']) throw Error('Missing resource: ' + n)
    return files[n + '.json']
  }))
  const domains = {
    all: hash(files),
    production: group('pokedex','berries','natures','subskills','evolution','xp','islands','ingredients'),
    skill: group('skill-tables','ingredients','pokedex','mythical'),
    research: group('pokedex','sleep-styles','sleep-rewards','sleep-dpr-source','sleep-last-roll-source','encounter-bands','event-parameters','snorlax-ranks'),
    cooking: group('recipes','ingredients','pot-tiers','meal-recovery'),
    activity: group('activities','event-parameters','pokedex','ingredients','recipes'),
    display: hash(files['meta.json']),
  }
  const extra = Object.entries(files).filter(([name]) => name !== 'meta.json' && !dependencies.has(name))
  return { ...domains, shared: hash([runtimeMeta, execution, extra]) }
}


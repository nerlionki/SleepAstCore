import { readFile } from 'node:fs/promises'
import { compileSkills } from './skill-v3.mjs'
import { compileActivities } from './activity-v3.mjs'
import { check, indexBy, lookup } from './v3-checks.mjs'

export async function catalog(name) {
  return JSON.parse(await readFile(new URL('../src/catalogs/' + name + '.json', import.meta.url), 'utf8'))
}

export function expandStyles(data, registry, pokemon) {
  const { definitions, associations } = data['sleep-styles.json']
  const styles = indexBy(definitions, 'style', 'raeStyleId')
  const rewards = indexBy(data['sleep-rewards.json'], 'reward')
  const islands = indexBy(data['islands.json'], 'island')
  indexBy(associations, 'association')
  const used = new Set()
  data['sleep-styles.json'] = associations.map(link => {
    const path = 'association/' + link.id
    const { sleepTypeId, ...style } = lookup(styles, link.raeStyleId, path)
    const reward = lookup(rewards, style.raeStyleId, path)
    const sleepType = registry.sleepTypes[sleepTypeId]
    check(pokemon.has(style.pokeId) && islands.has(link.island) && sleepType && Number.isInteger(sleepTypeId)
      && reward.pokeId === style.pokeId && reward.stars === style.stars && Number.isFinite(link.dpr) && link.dpr >= 0
      && Object.keys(link).every(k => k === 'raeStyleId' || (!(k in style) && k !== 'sleepType')), path)
    used.add(style.raeStyleId)
    return { ...link, ...style, sleepType }
  })
  check(used.size === styles.size, 'sleep-styles/unused')
}

function validateEvolution(graph, pokemon) {
  const visiting = new Set(), done = new Set()
  function visit(id) {
    if (done.has(id)) return
    check(pokemon.has(id) && !visiting.has(id), 'evolution/' + id)
    visiting.add(id)
    for (const [next] of graph[id]?.next ?? []) {
      check(graph[next]?.prev === id, 'evolution/' + id + '/next/' + next)
      visit(next)
    }
    visiting.delete(id)
    done.add(id)
  }
  for (const id of Object.keys(graph)) visit(Number(id))
}

function validateParameters(data, registry) {
  indexBy(registry.parameters, 'parameter')
  indexBy(registry.parameters, 'parameter', 'key')
  for (const p of registry.parameters) {
    const value = p.path.split('.').reduce((obj,k) => obj?.[k], data[p.file + '.json']?.modules)
    check(p.consumers?.length && p.source && p.since && p.category && p.confirmation, p.key + '/metadata')
    check(['members','sessions','minute','points','depth','score','minutes/point'].includes(p.unit) && Number.isFinite(value)
      && value >= p.min && value <= p.max && (p.unit === 'minutes/point' || Number.isInteger(value)), p.key + '/' + p.path)
  }
  const rules = data['rule-parameters.json'].modules
  const size = rules.timeline.teamTimeline.teamSize
  for (const table of [rules.timeline.teamHelpingBonus,rules.sleepRewards.teamResearchBonuses,
    rules.member.compareHelpingBonus,rules.whistle.planWhistle]) check(table.teamSize === size, 'teamSize')
  const clock = data['runtime-parameters.json'].modules.activities
  check(clock.activityDate.values.p002 === clock.localActivityDate.values.p001 * 60, 'game-day/reset')
}

// One projection per build or audit. Never modify the source files or an installed client snapshot.
export async function projectModel(data, api = '2', registry, archive) {
  registry ??= await catalog('model-v3')
  archive ??= await catalog('activity-archive')
  check(registry.version === 3, 'registry/version')
  const pokemon = indexBy(data['pokedex.json'], 'pokemon')
  const berries = indexBy(data['berries.json'], 'berries')
  const ingredients = indexBy(data['ingredients.json'], 'ingredients')
  const compatibility = data['compatibility-maps.json'].modules
  validateParameters(data,registry)
  validateEvolution(data['evolution.json'], pokemon)
  for (const b of berries.values()) check(Number.isInteger(b.typeId) && registry.types[b.typeId] === b.type, 'berry/' + b.id)
  for (const row of pokemon.values()) {
    const path = 'pokemon/' + row.id
    const partial = row.status === 'partial'
    if (!partial || row.berryId != null) {
      const berry = lookup(berries,row.berryId,path + '/berryId')
      row.berryType = berry.type
      if (!partial) row.berry = berry.name
    }
    for (const [key,names] of [['specialty',registry.specialties],['sleepType',registry.sleepTypes]]) {
      const id = row[key + 'Id']
      if (partial && id == null) continue
      check(Number.isInteger(id) && names[id], path + '/' + key)
      row[key] = names[id]
    }
    if (registry.skillAliases[row.mainSkillId]) row.mainSkill = registry.skillAliases[row.mainSkillId]
    for (const option of row.ingredients ?? []) lookup(ingredients,option.id,path + '/ingredient')
  }
  for (const n of indexBy(data['natures.json'],'nature').values())
    check(compatibility.boxio.NATURE_ID[n.id] === n.name, 'nature/' + n.id)
  for (const recipe of indexBy(data['recipes.json'],'recipe').values()) {
    for (const item of recipe.ingredients) check(ingredients.has(item.id) && Number.isInteger(item.count) && item.count > 0, 'recipe/' + recipe.id)
  }
  expandStyles(data, registry, pokemon)
  compileSkills(data, registry)
  const skills = indexBy(data['skill-tables.json'].modules.mainSkills.MAIN_SKILLS, 'skills')
  for (const [key, ids] of Object.entries(registry.familyMembers)) {
    check(registry.skillFamilies[key] && ids.length && new Set(ids).size === ids.length && ids.every(id => skills.has(id)), 'family/' + key)
  }
  if (api !== '1') {
    data['activities.json'] = compileActivities(data,archive,registry)
    // 2.0.9 treats pending side activities as prerequisites for a sleep draw.
    // Preserve the original data, dates, unknown parameters and all other gates.
    if (api === '2') for (const event of data['activities.json'].activities) {
      if (!event.features) continue
      event.features = event.features.map(feature => {
        if (!feature.domains.includes('research') || feature.status === 'informational') return feature
        const other = feature.domains.filter(domain => domain !== 'research')
        return other.length ? { ...feature, domains: other } : { ...feature, status: 'informational' }
      })
    }
    if (api === '3') compatibility.mainSkills.families = Object.fromEntries(Object.entries(registry.familyMembers).map(([id, ids]) => [registry.skillFamilies[id],ids]))
  }
  if (api !== '3') {
    delete data['rule-parameters.json'].modules.sleepSimulation.sleepSimulationSteps.maxSessions
    delete compatibility.boxio.legacyIngredientIds
    for (const row of pokemon.values()) {
      if (row.mainSkill) delete row.mainSkillId
      delete row.specialtyId
      delete row.sleepTypeId
      if (row.berry) delete row.berryId
    }
    for (const n of data['natures.json']) delete n.id
    for (const b of berries.values()) delete b.typeId
  }
}

export function statistics(data) {
  const pokemon = data['pokedex.json'], styles = data['sleep-styles.json']
  const partial = pokemon.filter(x => x.status === 'partial').length
  const recipes = data['recipes.json']
  const skills = data['skill-tables.json'].modules.mainSkills.MAIN_SKILLS
  return {
    pokemon: { rows: pokemon.length, partial, nonPartial: pokemon.length - partial },
    recipes: { rows: recipes.length, mix: recipes.filter(x => x.mix).length },
    sleepStyles: { rows: styles.length, raeStyleIdGroups: new Set(styles.map(x => x.raeStyleId)).size },
    activities: { rows: data['activities.json'].activities.length },
    mainSkills: { rows: skills.length, modeled: skills.filter(x => x.model).length },
  }
}


export async function missionCatalog(data) {
  const schedules = await catalog('event-missions')
  indexBy(schedules, 'missionSchedule', 'eventId')
  const events = indexBy(data['activities.json'].activities, 'activities')
  const items = data['calc-tables.json'].modules.items
  const inventory = new Set([...items.catalog, ...items.pokemonCatalog].map(x => x.id))
  const pokemon = new Set(data['pokedex.json'].map(x => x.id))
  return schedules.map(schedule => {
    const event = lookup(events, schedule.eventId, 'mission/event')
    const ids = new Set()
    check(schedule.source.startsWith('https://') && ['reference','confirmed'].includes(schedule.confirmation), schedule.eventId)
    for (const task of schedule.missions) {
      check(/^[a-z0-9-]+$/.test(task.id) && !ids.has(task.id) && task.requires.every(id => ids.has(id)), 'mission/' + task.id)
      const { kind, targetId, quantity } = task.reward
      check(task.limit === 1 && Number.isSafeInteger(task.count) && task.count > 0 && Number.isSafeInteger(quantity)
        && quantity > 0 && (kind === 'item' ? inventory.has(targetId) : kind === 'incense' ? pokemon.has(targetId)
          : kind === 'shards' && targetId === null), 'mission/' + task.id + '/reward')
      ids.add(task.id)
    }
    return { ...schedule, startsOn:event.startsOn, endsOn:event.endsOn }
  })
}

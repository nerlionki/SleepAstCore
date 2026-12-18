import { check, indexBy, lookup } from './v3-checks.mjs'

export function compileActivities(data, archive, registry) {
  const { templates, activities, ...header } = data['activities.json']
  check(header.modelVersion === 3, 'activities/modelVersion')
  const versions = new Map()
  for (const template of templates) {
    const key = template.id + '@' + template.version
    check(!versions.has(key) && Number.isInteger(template.version) && template.version > 0, key)
    versions.set(key, template.rules)
  }
  const events = indexBy(archive.events, 'archive')
  const ingredients = indexBy(data['ingredients.json'], 'ingredient')
  const berries = indexBy(data['berries.json'], 'berry')
  const weights = data['event-parameters.json'].sleep.upWeights
  const fields = data['runtime-contracts.json'].modules.activities.ACTIVITY_FIELDS
  const targets = { typeIds: 'types', specialtyIds: 'specialties', skillFamilyIds: 'skillFamilies', islandIds: 'islands' }
  indexBy(activities, 'activities')
  return { ...header, modelVersion: 2, activities: activities.map(source => {
    const { templateRef, candyBoost, favoriteBerryIds, islandIds, typeIds, ...event } = source
    const ref = lookup(events, event.id, 'archive')
    const rules = templateRef && lookup(versions, templateRef.id + '@' + templateRef.version, event.id)
    for (const key of ['name','startsOn','endsOn','source']) event[key] ??= ref[key]
    const berry = id => lookup(berries, id, event.id + '/berryId').name
    if (favoriteBerryIds) event.favoriteBerries = Object.fromEntries(Object.entries(favoriteBerryIds).map(([k,v]) => [k,berry(v)]))
    if (candyBoost) {
      const { kind, ...boost } = candyBoost
      check(['standard','mini'].includes(kind), event.id + '/candyBoost')
      event.miniCandyBoost = boost
    }
    const used = new Set()
    const compiled = new Map()
    function compileRule({id, use, target, effects, inherit, ...rest}) {
      const path = event.id + '/' + id
      check(typeof id === 'string' && id && !used.has(id), path)
      used.add(id)
      if (inherit != null) {
        check(!use && !target && !effects && !Object.keys(rest).length, path + '/inherit-overrides')
        const inherited = structuredClone(lookup(compiled, inherit, path + '/inherit'))
        compiled.set(id, inherited)
        return inherited
      }
      if (use != null) check(rules && Object.hasOwn(rules,use), path + '/use')
      const rule = { ...rest }
      if (target) {
        rule.target = {}
        for (const [k,raw] of Object.entries(target)) {
          const values = raw === '$event' ? { islandIds, typeIds }[k] : raw
          const field = targets[k] ?? k
          check(Array.isArray(values) && values.length && new Set(values).size === values.length, path + '/' + k)
          rule.target[field] = registry[field] ? values.map(v => {
            check(Number.isSafeInteger(v) && registry[field][v], path + '/' + k + '/' + v)
            return registry[field][v]
          }) : values
        }
      }
      const out = rule.effects = {}
      for (const [key,value] of Object.entries({ ...(use && rules[use].effects), ...effects })) {
        if (key === 'modifiers') {
          for (const m of value) {
            const field = registry.modifiers[m.modifierId]
            check(Number.isSafeInteger(m.modifierId) && fields[field] && !(field in out)
              && m.operator === (fields[field].kind === 'add' ? 1 : 2), path + '/modifiers/' + m.modifierId)
            out[field] = m.value
          }
        } else if (key === 'encounterBoost') {
          check(value.profileRef === 'sleep.upWeights' && ['small','mid','large'].includes(value.tier), path + '/encounterBoost')
          out.encounterWeightMultiplier = weights[value.tier]
        } else if (key === 'favoredBerryIds') out.favoredBerries = value.map(berry)
        else if (key === 'fixedIngredientDrops' || key === 'extraIngredientEnergyMultipliers') {
          indexBy(value, path + '/' + key, 'ingredientId')
          out[key] = Object.fromEntries(value.map(v => [lookup(ingredients,v.ingredientId,path).name,v.value]))
        } else if (key === 'recipeEnergyModifiers') {
          out[key] = value.map(({ ingredientIds, ...row }) => ({ ...row, ingredientNames: ingredientIds.map(v => lookup(ingredients,v,path).name) }))
        } else {
          check(!Object.values(registry.modifiers).includes(key) && key !== 'encounterWeightMultiplier', path + '/' + key)
          out[key] = value
        }
      }
      compiled.set(id, rule)
      return rule
    }
    event.rules = event.rules.map(compileRule)
    if (event.phases) {
      indexBy(event.phases,event.id + '/windows')
      if (templateRef?.id === 'legendary') {
        let start = event.startsOn
        for (const phase of event.phases) {
          check(phase.startsOn === start, event.id + '/gap-or-overlap/' + phase.id)
          start = phase.endsOn
        }
        check(start === event.endsOn, event.id + '/missing-end')
      }
      event.phases = event.phases.map(({ id, ...phase }) => {
        check(phase.startsOn >= event.startsOn && phase.endsOn <= event.endsOn && phase.startsOn < phase.endsOn, event.id + '/' + id)
        return { ...phase, rules: phase.rules.map(compileRule) }
      })
    }
    return event
  }) }
}


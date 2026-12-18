import { check, indexBy, lookup } from './v3-checks.mjs'

const operators = {
  101: 'charge', 102: ['heal', 'drainEnergy'], 103: 'currency', 104: 'giveItem',
  105: ['ingredients', 'firstIngredient'], 106: 'berries', 107: 'help', 108: 'skillOnlyHelp',
  109: 'grantSkillActivation', 110: 'pot', 111: 'crit', 112: 'zone', 113: ['onceBonus', 'accumulateRelease'],
}

function expression(node, id, params, types) {
  if (!node || typeof node !== 'object') return node
  const child = item => expression(item, node.skill ?? id, params, types)
  if (Array.isArray(node)) return node.map(child)
  const param = key => lookup(params.get(id), key, 'skill/' + id + '/paramId')
  const out = {}
  for (const [key, value] of Object.entries(node)) {
    if (key === 'op' && value !== 'sequence') {
      const op = operators[value]
      check(Number.isInteger(value) && op && (!Array.isArray(op) || op.includes(node.kind)), 'skill/' + id + '/op')
      out.op = Array.isArray(op) ? node.kind : op
    } else if (key === 'kind' && Array.isArray(operators[node.op])) continue
    else if (key === 'paramId') {
      const p = param(value)
      check((p.unit === 2) === (node.percent === true), 'skill/' + id + '/unit/' + value)
      out.column = p.label
    } else if (key === 'rangeIds') out.range = value.map(k => param(k).label)
    else if (key === 'excludeTypeId') {
      check(Number.isInteger(value) && types[value], 'skill/' + id + '/excludeTypeId')
      out.targetTypeNot = types[value]
    } else out[key] = child(value)
  }
  return out
}

function selection(skill, definition, pools, profiles, ingredients) {
  const path = 'skill/' + skill.id
  const { maxLevel, amounts, draws, selectionKind } = definition
  check(skill.definitionId === definition.id && selectionKind === 1 && draws === 1, path + '/definitionId')
  const pool = lookup(pools, skill.poolId, path + '/poolId').ingredientIds
  const special = Object.hasOwn(skill, 'outcomeProfileId') ? lookup(profiles, skill.outcomeProfileId, path + '/outcomeProfileId') : null
  check(pool.length === (special ? 4 : 3) && new Set(pool).size === pool.length && pool.every(id => ingredients.has(id)), path + '/ingredientIds')
  const validLevels = rows => rows.length === maxLevel && rows.every(v => Number.isSafeInteger(v) && v > 0)
  check(Number.isSafeInteger(maxLevel) && maxLevel > 0 && validLevels(amounts), path + '/levels')
  const columns = ['食材'], levels = amounts.map(v => [String(v)])
  const effect = { op: 'ingredients', amount: { column: columns[0] }, pool, draws }
  const effects = [effect]
  if (special) {
    const [n, d] = special.chance
    check(special.chance.length === 2 && [n,d].every(Number.isSafeInteger) && n > 0 && n < d, path + '/chance')
    const chance = n / d
    if (special.kind === 1) {
      const rows = special.outcomes
      check(special.currency === 'dreamShards' && rows.length === 2 &&
        rows.every(r => Number.isSafeInteger(r.weight) && r.weight > 0 && validLevels(r.byLevel)), path + '/outcomes')
      const total = rows.reduce((sum,r) => sum + r.weight, 0)
      columns.push('梦碎', '大成功')
      effect.chance = { probability: chance, test: 'gte', expectedProbability: 1 - chance }
      const add = rows.map(({weight, byLevel}, i) => {
        levels.forEach((row,j) => row.push(String(byLevel[j])))
        return { multiply: [{ column: columns[i+1] }, (n * weight) / (d * total)] }
      })
      effects.push({ op: 'currency', amount: { add }, currency: special.currency, profiles: ['expected'] })
    } else {
      const hit = special.multiplier
      check(special.kind === 2 && Number.isSafeInteger(hit) && hit > 1, path + '/multiplier')
      columns.push('大成功')
      levels.forEach((row,i) => row.push(String(amounts[i] * hit)))
      effect.amount = { multiply: [effect.amount, { expected: 1 + chance * (hit-1), sampled: { randomMultiplier: { chance, hit, miss: 1 } } }] }
    }
  }
  const { definitionId, poolId, outcomeProfileId, ...base } = skill
  return { ...base, maxLevel, columns, levels, model: { classification: 'other', tags: [], effects, copyable: true, comparisonFastPath: false } }
}

export function compileSkills(data, registry) {
  const { mainSkills, skillEffects } = data['skill-tables.json'].modules
  const { MAIN_SKILLS: skills, ingredientSelection: def } = mainSkills
  const pools = indexBy(def.pools, 'pool'), profiles = indexBy(def.outcomes, 'outcomes')
  const ingredients = indexBy(data['ingredients.json'], 'ingredient')
  const params = new Map(skills.map(s => [s.id, indexBy(s.parameters ?? [], 'skill/' + s.id + '/parameters')]))
  const route = data['compatibility-maps.json'].modules.mainSkills
  const byId = indexBy(skills, 'skill')
  route.selectByPokemon = {}
  skillEffects.SELECT_POOLS = {}
  const owners = new Set()
  for (const row of data['pokedex.json']) {
    if (row.status === 'partial' && row.mainSkillId == null) continue
    const skill = lookup(byId, row.mainSkillId, 'pokedex/' + row.id + '/mainSkillId')
    if (skill.definitionId != null) {
      owners.add(skill.id)
      if (!skill.outcomeProfileId && skill.id !== route.selectDefault) route.selectByPokemon[row.id] = skill.id
    }
  }
  mainSkills.MAIN_SKILLS = skills.map(skill => {
    const path = 'skill/' + skill.id
    if (skill.definitionId != null) {
      check(owners.has(skill.id), path + '/owners')
      const result = selection(skill, def, pools, profiles, ingredients)
      if (!skill.outcomeProfileId) skillEffects.SELECT_POOLS[skill.id] = result.model.effects[0].pool
      return result
    }
    if (skill.model === null) return skill
    const { parameters, ...base } = skill
    const columns = parameters.map(p => p.label)
    check(new Set(columns).size === columns.length && (!columns.length || skill.levels.length === skill.maxLevel), path + '/levels')
    const levels = skill.levels.map(row => {
      check(Object.keys(row).length === parameters.length, path + '/parameters')
      return parameters.map(({id, unit, kind}) => {
        const v = row[id]
        check(Number.isInteger(kind) && kind >= 1 && kind <= 12 && unit === ([9,11].includes(kind) ? 2 : kind === 12 ? 3 : 1)
          && Number.isFinite(v) && v >= 0 && (unit !== 2 || v <= 1) && (![6,7].includes(kind) || Number.isInteger(v)), path + '/level/' + id)
        return unit === 2 ? Number((100*v).toFixed(10)) + '%' : String(v)
      })
    })
    return { ...base, columns, levels, model: expression(skill.model, skill.id, params, registry.types) }
  })
  delete mainSkills.ingredientSelection
}


// Keep presentation strings in the compatibility projection. Numeric values
// and units are carried separately for V3 engines.
export function skillParameters(skills, compiled) {
  return Object.fromEntries(skills.filter(s => s.model !== null).map(skill => {
    if (skill.definitionId != null) {
      const projected = compiled.find(row => row.id === skill.id)
      return [skill.id, projected.columns.map((label, index) => ({
        id: index + 1, label, unit: 1, values: projected.levels.map(row => Number(row[index])),
      }))]
    }
    const parameters = skill.parameters ?? []
    return [skill.id, parameters.map(({id, label, unit}) => ({
      id, label, unit, values: skill.levels.map(row => row[id]),
    }))]
  }))
}

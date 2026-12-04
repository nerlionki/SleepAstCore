const islands = ['greengrass', 'cyan', 'taupe', 'snowdrop', 'lapis', 'powerplant', 'canyon', 'greenex', 'cyanex']

/** Checks the RAE lottery data published through v2. */
export function validateSleepLottery(data) {
  const source = data['sleep-last-roll-source.json']
  const filler = source?.raeFiller
  const sleep = data['event-parameters.json']?.sleep
  const weights = sleep?.upWeights
  const share = sleep?.raeRestrictedLeaderChance
  if (!weights || ['normal', 'small', 'mid', 'large'].some(key => !Number.isFinite(weights[key]) || weights[key] <= 0)
    || weights.blocked !== 0 || !Number.isFinite(share) || share < 0 || share > 1) {
    throw new Error('Invalid RAE sleep lottery weights')
  }
  if (typeof filler?.source !== 'string' || !filler.source || !Number.isSafeInteger(filler.baseStyleCount) || filler.baseStyleCount <= 0 ||
    !filler.byIsland || !Array.isArray(source.excludedInternalIds) ||
    source.excludedInternalIds.some(id => !Number.isSafeInteger(id) || id < 1)) {
    throw new Error('Invalid RAE sleep lottery source')
  }
  const rewards = new Map()
  for (const row of data['sleep-rewards.json']) {
    const key = row.pokeId + ':' + row.stars
    if (!rewards.has(key)) rewards.set(key, row.id)
  }
  const candidates = new Map(islands.map(island => [island, new Set()]))
  const styles = data['sleep-styles.json']
  const hasCanonicalIds = styles.some(style => style.raeStyleId !== undefined)
  const linkage = new Map(data['sleep-dpr-source.json'].entries.map(({ key, internalId }) => [key, internalId]))
  for (const style of styles) {
    const islandCandidates = candidates.get(style.island)
    if (!islandCandidates) continue
    if (hasCanonicalIds) {
      const { island, pokeId, stars, styleId, raeStyleId } = style
      const expected = linkage.get(`${island}:${pokeId}:${stars}:${styleId ?? ''}`) ?? styleId
      if (!Number.isSafeInteger(raeStyleId) || raeStyleId <= 0 || expected !== raeStyleId || islandCandidates.has(raeStyleId)) {
        throw new Error(`Invalid RAE sleep style linkage for ${island}:${raeStyleId}`)
      }
      islandCandidates.add(raeStyleId)
    } else {
      islandCandidates.add(style.styleId ?? rewards.get(style.pokeId + ':' + style.stars))
    }
  }
  for (const island of islands) {
    const rows = filler.byIsland[island]
    if (!rows || Array.isArray(rows) || !Object.values(rows).includes(true) ||
      Object.entries(rows).some(([id, enabled]) => !/^[1-9][0-9]*$/.test(id) || typeof enabled !== 'boolean' ||
        (enabled && !candidates.get(island).has(Number(id))))) {
      throw new Error('Invalid RAE filler data for ' + island)
    }
  }
}

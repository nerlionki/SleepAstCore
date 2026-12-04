export const UNIFIED_CATALOG_CAPABILITY = 'unified-pokedex-skills'

export function validatePokemonCatalog(data, capabilities) {
  const pokemon = data['pokedex.json']
  const skills = data['skill-tables.json'].modules.mainSkills.MAIN_SKILLS
  const ids = new Set(pokemon.map(row => row.id))
  const skillsById = new Map(skills.map(row => [row.id, row]))
  const announcements = data['meta.json'].announcedContent
  const hasCatalogAnnouncements = Object.entries(announcements ?? {}).some(([key, value]) =>
    key !== 'activities' && key !== 'sources' && Array.isArray(value) && value.length > 0)
  const unified = capabilities.includes(UNIFIED_CATALOG_CAPABILITY)
  if ((!unified && (pokemon.some(row => row.status === 'partial') || skills.some(row => row.model === null)))
    || (unified && hasCatalogAnnouncements) || ids.size !== pokemon.length) throw Error('Incompatible game-data catalog')
  for (const row of pokemon) {
    if (!Number.isSafeInteger(row.id) || row.id <= 0 || typeof row.name !== 'string' || !row.name ||
      (row.status != null && row.status !== 'partial') ||
      (row.mainSkillId != null && (!skillsById.has(row.mainSkillId) || row.status !== 'partial' && skillsById.get(row.mainSkillId)?.model === null)) ||
      [row.evolution?.next, row.evolution?.previous].some(id => id != null && !ids.has(id))) throw Error('Invalid Pokémon catalog reference')
  }
}

export function check(ok, path) {
  if (!ok) throw Error('Invalid V3 reference or value at ' + path)
}
export function indexBy(rows, path, key = 'id') {
  const map = new Map()
  for (const row of rows) {
    const id = row[key]
    check((typeof id === 'string' ? id.length > 0 : Number.isSafeInteger(id) && id > 0) && !map.has(id), path + '/' + id)
    map.set(id, row)
  }
  return map
}
export function lookup(map, key, path) {
  check(map?.has(key), path + '/' + key)
  return map.get(key)
}


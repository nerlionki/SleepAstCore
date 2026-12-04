import fs from 'node:fs';
const source = JSON.parse(
  fs.readFileSync('src/data/sleep-dpr-source.json', 'utf8')
);
for (const spoId of [10, 28, 42, 51, 56, 61, 79, 83]) {
  const rows = source.entries.filter(row => row.spoId === spoId);
  const summary = new Map();
  for (const row of rows) {
    const key = `${row.sourceMapId}:${row.spo}:${row.dpr}:${row.estimated === true}`;
    summary.set(key, (summary.get(key) ?? 0) + 1);
  }
  console.log('\nspoId', spoId, 'rows', rows.length);
  console.log([...summary.keys()].slice(0, 12).join('\n'));
}

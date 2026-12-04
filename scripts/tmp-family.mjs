import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const sharp = createRequire('D:/个人项目/PokeSleepAst/app/package.json')(
  'sharp'
);
const srcDir = path.join(process.env.TEMP, 'rae-poke');
const core = 'D:/个人项目/SleepAstCore/src/assets/imgs/pokemon';
const client = 'D:/个人项目/PokeSleepAst/core/src/assets/imgs/pokemon';

function knockOutEdge(data, width, height) {
  if (data[3] === 0) return false;
  const bg = [data[0], data[1], data[2]];
  const seen = new Uint8Array(width * height);
  const stack = [];
  const match = index => {
    const offset = index * 4;
    return (
      Math.abs(data[offset] - bg[0]) <= 8 &&
      Math.abs(data[offset + 1] - bg[1]) <= 8 &&
      Math.abs(data[offset + 2] - bg[2]) <= 8 &&
      data[offset + 3] > 0
    );
  };
  for (let x = 0; x < width; x++) {
    stack.push(x, (height - 1) * width + x);
  }
  for (let y = 0; y < height; y++) stack.push(y * width, y * width + width - 1);
  let removed = 0;
  while (stack.length) {
    const index = stack.pop();
    if (seen[index] || !match(index)) continue;
    seen[index] = 1;
    data[index * 4 + 3] = 0;
    removed++;
    const x = index % width;
    const y = (index / width) | 0;
    if (x > 0) stack.push(index - 1);
    if (x + 1 < width) stack.push(index + 1);
    if (y > 0) stack.push(index - width);
    if (y + 1 < height) stack.push(index + width);
  }
  return removed;
}

async function writeSprite(sourceName, relative, width) {
  const loaded = await sharp(path.join(srcDir, sourceName))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const removed = knockOutEdge(
    loaded.data,
    loaded.info.width,
    loaded.info.height
  );
  const encoded = await sharp(loaded.data, {
    raw: { width: loaded.info.width, height: loaded.info.height, channels: 4 }
  })
    .resize({ width })
    .webp({ quality: 80, alphaQuality: 80, effort: 4 })
    .toBuffer();
  const targets = relative.includes('/shiny/') ? [core] : [core, client];
  for (const root of targets) {
    const dest = path.join(root, relative);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, encoded);
  }
  const meta = await sharp(encoded).metadata();
  console.log(
    relative,
    meta.width,
    meta.height,
    encoded.length,
    removed ? `cleared ${removed}` : 'kept'
  );
}

const jobs = [
  ['icon-546.png', 'icons/546.webp', 128],
  ['portrait-546.png', 'portrait/546.webp', 256],
  ['icon-547.png', 'icons/547.webp', 128],
  ['portrait-547.png', 'portrait/547.webp', 256],
  ['icon-shiny-546.png', 'icons/shiny/546.webp', 128],
  ['portrait-shiny-546.png', 'portrait/shiny/546.webp', 256],
  ['icon-shiny-547.png', 'icons/shiny/547.webp', 128],
  ['portrait-shiny-547.png', 'portrait/shiny/547.webp', 256]
];
for (const job of jobs) await writeSprite(...job);

function unescape(file) {
  return fs
    .readFileSync(path.join(process.env.TEMP, file), 'utf8')
    .replace(/\\"/g, '"');
}
function grab(text, key) {
  const at = text.indexOf(key);
  const openAt = text.slice(at).search(/[{[]/);
  const open = text[at + openAt];
  const close = open === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = at + openAt; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === open) depth++;
    else if (char === close) {
      depth--;
      if (depth === 0) return JSON.parse(text.slice(at + openAt, i + 1));
    }
  }
  throw new Error(key);
}
const page546 = unescape('rae-546.html');
const names = {};
for (const match of page546.matchAll(/"((?:onSnorlax|\d+-\d+))":"([^"]+)"/g))
  names[match[1]] = match[2];
const maps = {
  1: 'greengrass',
  2: 'cyan',
  7: 'canyon',
  10001: 'greenex',
  10002: 'cyanex'
};
const styles = JSON.parse(
  fs.readFileSync('src/data/sleep-styles.json', 'utf8')
);
const dprByKey = new Map();
for (const row of styles) {
  if (row.spoId == null) continue;
  dprByKey.set(`${row.island}:${row.spoId}`, row);
}
const pages = [
  [546, '木棉球', page546],
  [547, '风妖精', unescape('rae-547.html')]
];
const added = [];
let nextId = Math.max(...styles.map(row => row.id)) + 1;
for (const [pokeId, name, text] of pages) {
  const start = text.indexOf(`"pokemon":{"id":"${pokeId}"`);
  const slice = text.slice(start, start + 80000);
  const base = grab(slice, 'sleepStyleBaseDataMap');
  const links = grab(slice, 'sleepStyleLinkages');
  const order = ['greengrass', 'cyan', 'canyon', 'greenex', 'cyanex'];
  const rows = links
    .filter(link => link.pokedexId === pokeId)
    .map(link => {
      const style = base[String(link.sleepStyleInternalId)];
      const island = maps[link.mapId];
      const known = dprByKey.get(`${island}:${style.spoId}`);
      if (!island || !known || known.dprSource?.includes('旧公式估算'))
        return null;
      return {
        pokeId,
        name,
        island,
        sleepType: '安然入睡',
        stars: style.rarity,
        styleName: names[style.i18nKey] ?? '还未公布',
        dpr: known.dpr,
        spoId: style.spoId,
        dprSource: `RAE pokedex/${pokeId} 睡姿档，沿用同岛屿 spo ${style.spoId} 睡意之力，2026-11-12`,
        dprSettled: known.dprSettled,
        dprEstimated: known.dprEstimated,
        internalId: style.internalId,
        i18nKey: style.i18nKey
      };
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        order.indexOf(a.island) - order.indexOf(b.island) || a.stars - b.stars
    );
  for (const row of rows) {
    if (!row) continue;
    const { internalId, i18nKey, ...publicRow } = row;
    added.push({ id: nextId++, ...publicRow, internalId, i18nKey });
  }
}
const publicRows = added.map(({ internalId, i18nKey, ...row }) => row);
console.log('names', names.onSnorlax, 'unresolved', [
  ...new Set(
    added
      .filter(row => row.styleName === '还未公布')
      .map(row => `${row.pokeId}:${row.i18nKey}`)
  )
]);
console.log(
  'rows',
  publicRows.length,
  'skipped spo',
  added.length ? '' : 'see nulls'
);
const skipped = [];
for (const [pokeId, name, text] of pages) {
  const start = text.indexOf(`"pokemon":{"id":"${pokeId}"`);
  const base = grab(text.slice(start, start + 80000), 'sleepStyleBaseDataMap');
  for (const style of Object.values(base)) {
    if (
      ![...dprByKey.keys()].some(key => key.endsWith(`:${style.spoId}`)) ||
      [...dprByKey.values()].every(
        row =>
          row.spoId !== style.spoId || row.dprSource?.includes('旧公式估算')
      )
    )
      skipped.push(`${name} ${style.i18nKey} spo ${style.spoId}`);
  }
}
console.log('no verified drowsy power', [...new Set(skipped)]);

function appendStyles(file, rows) {
  const text = fs.readFileSync(file, 'utf8').replace(/\s*$/, '');
  if (!text.endsWith(']')) throw new Error(`bad ending ${file}`);
  const chunk = rows
    .map(row => JSON.stringify(row, null, 2).replace(/^/gm, '  '))
    .join(',\n');
  fs.writeFileSync(
    file,
    text.slice(0, -1).replace(/\s*$/, '') + ',\n' + chunk + '\n]\n'
  );
}
const targets = [
  'src/data/sleep-styles.json',
  'D:/个人项目/PokeSleepAst/core/src/data/sleep-styles.json'
];
for (const file of targets) appendStyles(file, publicRows);
console.log('appended', publicRows.length);

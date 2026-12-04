import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const sharp = createRequire('D:/个人项目/PokeSleepAst/app/package.json')(
  'sharp'
);
const dir = path.join(process.env.TEMP, 'rae-poke');
fs.mkdirSync(dir, { recursive: true });

async function download(src, name) {
  const dest = path.join(dir, name);
  if (!fs.existsSync(dest)) {
    const response = await fetch(
      'https://cdn.raenonx.cc/api/content/pks?src=' + src
    );
    fs.writeFileSync(dest, Buffer.from(await response.arrayBuffer()));
  }
}

await download('/images/pokemon/icons/547.png', 'icon-547.png');
await download('/images/pokemon/icons/shiny/547.png', 'icon-shiny-547.png');
await download('/images/pokemon/icons/546.png', 'icon-546.png');
await download('/images/pokemon/icons/shiny/546.png', 'icon-shiny-546.png');

function knockOutExact(data, width, height) {
  const bg = [data[0], data[1], data[2]];
  if (data[3] === 0) return 0;
  const seen = new Uint8Array(width * height);
  const stack = [];
  const match = index => {
    const offset = index * 4;
    return (
      data[offset] === bg[0] &&
      data[offset + 1] === bg[1] &&
      data[offset + 2] === bg[2] &&
      data[offset + 3] > 0
    );
  };
  for (let x = 0; x < width; x++) stack.push(x, (height - 1) * width + x);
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

const core = 'D:/个人项目/SleepAstCore/src/assets/imgs/pokemon';
const client = 'D:/个人项目/PokeSleepAst/core/src/assets/imgs/pokemon';
const jobs = [
  ['icon-547.png', 'icons/547.webp', true],
  ['icon-shiny-547.png', 'icons/shiny/547.webp', false],
  ['icon-546.png', 'icons/546.webp', true],
  ['icon-shiny-546.png', 'icons/shiny/546.webp', false]
];
for (const [source, relative, copyClient] of jobs) {
  const loaded = await sharp(path.join(dir, source))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const corner = [
    loaded.data[0],
    loaded.data[1],
    loaded.data[2],
    loaded.data[3]
  ];
  const removed = knockOutExact(
    loaded.data,
    loaded.info.width,
    loaded.info.height
  );
  const encoded = await sharp(loaded.data, {
    raw: { width: loaded.info.width, height: loaded.info.height, channels: 4 }
  })
    .resize({ width: 128 })
    .webp({ quality: 80, alphaQuality: 100, effort: 4 })
    .toBuffer();
  const preview = path.join(dir, 'fixed-' + source.replace('.png', '.webp'));
  fs.writeFileSync(preview, encoded);
  const roots = copyClient ? [core, client] : [core];
  for (const root of roots)
    fs.writeFileSync(path.join(root, relative), encoded);
  console.log(
    relative,
    'corner',
    corner.join(','),
    'cleared',
    removed,
    'bytes',
    encoded.length
  );
}

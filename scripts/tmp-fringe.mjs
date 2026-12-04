import { createRequire } from 'node:module';
import path from 'node:path';
const sharp = createRequire('D:/个人项目/PokeSleepAst/app/package.json')(
  'sharp'
);

function knockOutExact(data, width, height) {
  const bg = [data[0], data[1], data[2]];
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
  while (stack.length) {
    const index = stack.pop();
    if (seen[index] || !match(index)) continue;
    seen[index] = 1;
    data[index * 4 + 3] = 0;
    const x = index % width;
    const y = (index / width) | 0;
    if (x > 0) stack.push(index - 1);
    if (x + 1 < width) stack.push(index + 1);
    if (y > 0) stack.push(index - width);
    if (y + 1 < height) stack.push(index + width);
  }
  return bg;
}

const file = path.join(process.env.TEMP, 'rae-poke', 'icon-shiny-547.png');
const loaded = await sharp(file)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const { data, info } = loaded;
const bg = knockOutExact(data, info.width, info.height);
const fringe = new Map();
const interior = new Map();
for (let y = 1; y < info.height - 1; y++) {
  for (let x = 1; x < info.width - 1; x++) {
    const index = y * info.width + x;
    const offset = index * 4;
    if (data[offset + 3] === 0) continue;
    const key = `${data[offset]},${data[offset + 1]},${data[offset + 2]}`;
    const touches = [
      index - 1,
      index + 1,
      index - info.width,
      index + info.width
    ].some(next => data[next * 4 + 3] === 0);
    const bucket = touches ? fringe : interior;
    bucket.set(key, (bucket.get(key) ?? 0) + 1);
  }
}
console.log('bg', bg.join(','));
console.log(
  'fringe',
  [...fringe.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)
);
console.log(
  'interior light',
  [...interior.entries()]
    .filter(
      ([key]) =>
        key.startsWith('255,255') ||
        key.startsWith('254,254') ||
        key.startsWith('255,254')
    )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
);

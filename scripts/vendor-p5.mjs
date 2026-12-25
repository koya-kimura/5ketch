import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const p5Dir = path.join(root, 'node_modules', 'p5');
const libsDir = path.join(root, 'libs');

const copies = [
  ['lib/p5.js', 'p5.js'],
  ['lib/p5.min.js', 'p5.min.js'],
  ['lib/addons/p5.sound.min.js', 'p5.sound.min.js'],
  ['license.txt', 'p5.LICENSE.txt'],
];

for (const [from, to] of copies) {
  const source = path.join(p5Dir, from);
  if (!fs.existsSync(source)) {
    console.error(`Missing ${source}. Run "npm ci" first.`);
    process.exit(1);
  }
  fs.mkdirSync(libsDir, { recursive: true });
  fs.copyFileSync(source, path.join(libsDir, to));
  console.log(`vendored ${to}`);
}

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSketch } from '../server/store.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const title = process.argv.slice(2).join(' ').trim();
const detail = createSketch(root, { title });
console.log(`created sketches/${detail.meta.id}  (title: ${detail.meta.title}, public: false)`);
console.log('Run "npm run dev" and open the sketch from the gallery, or edit sketches/' + detail.meta.id + '/ directly.');

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  localLibrarySources,
  manifestEntry,
  renderRuntimeHtml,
  runtimeLibs,
  runtimeScriptPlan,
  sortManifest,
} from '../shared/runtime.mjs';
import { hasSketchThumbnail, listAssetLibrary, listSketchIds, readRegistry, readSketchMeta } from '../server/store.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('dist/index.html not found. Run "vite build" first.');
  process.exit(1);
}

/** @param {string} file */
function readRegular(file, label) {
  let stat;
  try {
    stat = fs.lstatSync(file);
  } catch {
    throw new Error(`Missing ${label}: ${path.relative(root, file)}`);
  }
  if (!stat.isFile()) throw new Error(`Not a regular file (symlinks are not copied): ${path.relative(root, file)}`);
  return fs.readFileSync(file);
}

// Idempotent: remove only the pieces owned by this script.
for (const dir of ['sketches', 'libs', 'data', 'assets']) {
  fs.rmSync(path.join(dist, dir), { recursive: true, force: true });
}

const registry = readRegistry(root);
const metas = listSketchIds(root).map((id) => readSketchMeta(root, id));
const publicMetas = metas.filter((meta) => meta.public === true).sort(sortManifest);
const privateCount = metas.length - publicMetas.length;

/** @type {Map<string, string>} */
const libsToCopy = new Map();
const manifestSketches = [];
let thumbCount = 0;

for (const meta of publicMetas) {
  const plan = runtimeScriptPlan(registry, meta);
  const libs = plan.libraries;
  for (const lib of libs) {
    const match = /^libs\/([A-Za-z0-9][A-Za-z0-9._-]*\.js)$/.exec(lib.src);
    if (!match) continue; // remote URL or sketch-local library copy
    libsToCopy.set(match[1], path.join(root, 'libs', match[1]));
  }

  const outDir = path.join(dist, 'sketches', meta.id);
  fs.mkdirSync(outDir, { recursive: true });

  for (const file of meta.files) {
    const data = readRegular(path.join(root, 'sketches', meta.id, file), `sketch file ${meta.id}/${file}`);
    fs.writeFileSync(path.join(outDir, file), data);
  }

  fs.writeFileSync(
    path.join(outDir, 'index.html'),
    renderRuntimeHtml({ id: meta.id, title: meta.title, libraries: libs, files: plan.files }),
  );

  const hasThumb = hasSketchThumbnail(root, meta.id);
  if (hasThumb) {
    const thumbData = readRegular(path.join(root, 'sketches', meta.id, 'thumb.webp'), `thumbnail ${meta.id}`);
    fs.writeFileSync(path.join(outDir, 'thumb.webp'), thumbData);
    thumbCount += 1;
  }

  manifestSketches.push(
    manifestEntry(meta, {
      previewUrl: `sketches/${meta.id}/index.html`,
      thumbUrl: hasThumb ? `sketches/${meta.id}/thumb.webp` : null,
      localLibraries: localLibrarySources(runtimeLibs(registry, meta.libraries, meta.files)),
    }),
  );
}

if (libsToCopy.size > 0) fs.mkdirSync(path.join(dist, 'libs'), { recursive: true });
for (const [fileName, source] of libsToCopy) {
  fs.writeFileSync(path.join(dist, 'libs', fileName), readRegular(source, `library ${fileName}`));
}

// Shared assets are copied under dist/assets/ (app bundles live in dist/_app/).
// All material placed in assets/ is treated as publishable.
const assetLibrary = listAssetLibrary(root);
for (const asset of assetLibrary.assets) {
  const segments = asset.path.split('/');
  const source = path.join(root, 'assets', ...segments);
  const target = path.join(dist, 'assets', ...segments);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, readRegular(source, `asset ${asset.path}`));
}

fs.mkdirSync(path.join(dist, 'data'), { recursive: true });
fs.writeFileSync(
  path.join(dist, 'data', 'sketches.json'),
  `${JSON.stringify({ sketches: manifestSketches }, null, 2)}\n`,
);

console.log(
  `[build-static] public=${publicMetas.length} private-excluded=${privateCount} libs=${libsToCopy.size} thumbs=${thumbCount}/${publicMetas.length} assets=${assetLibrary.assets.length}`,
);

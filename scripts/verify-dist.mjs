import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, listAssetLibrary, listSketchIds, readRegistry, readSketchMeta } from '../server/store.mjs';
import { runtimeLibs, runtimeScriptPlan } from '../shared/runtime.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
/** @type {string[]} */
const errors = [];

/** @param {string} message */
function fail(message) {
  errors.push(message);
}

/** @param {string} dir @returns {string[]} */
function walkFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      fail(`symlink found in dist: ${path.relative(dist, full)}`);
      continue;
    }
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const indexFile = path.join(dist, 'index.html');
if (!fs.existsSync(indexFile)) {
  console.error('verify-dist: dist/index.html is missing');
  process.exit(1);
}

const ids = listSketchIds(root);
const metas = ids.map((id) => readSketchMeta(root, id));
const publicIds = new Set(metas.filter((meta) => meta.public).map((meta) => meta.id));
const privateMetas = metas.filter((meta) => !meta.public);
const registry = readRegistry(root);

// 1. Manifest must match exactly the public sketches generated from disk.
let manifest = { sketches: [] };
try {
  manifest = JSON.parse(fs.readFileSync(path.join(dist, 'data', 'sketches.json'), 'utf8'));
} catch {
  fail('dist/data/sketches.json is missing or invalid');
}
const expectedManifest = buildManifest(root, { mode: 'public' });
if (JSON.stringify(manifest) !== JSON.stringify(expectedManifest)) {
  fail('dist/data/sketches.json does not match the public sketches on disk');
}
for (const sketch of manifest.sketches || []) {
  if (sketch.public !== true) fail(`non-public sketch in dist manifest: ${sketch.id}`);
  if (privateMetas.some((meta) => meta.id === sketch.id)) fail(`private sketch in dist manifest: ${sketch.id}`);
}

// 2. dist/sketches contains exactly the public sketches.
const distSketchesDir = path.join(dist, 'sketches');
const distSketchIds = fs.existsSync(distSketchesDir)
  ? fs.readdirSync(distSketchesDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
  : [];
for (const id of distSketchIds) {
  if (!publicIds.has(id)) fail(`unexpected directory in dist/sketches: ${id}`);
}
for (const id of publicIds) {
  if (!distSketchIds.includes(id)) fail(`missing public sketch in dist: ${id}`);
}

// 3. Every public sketch: runtime HTML exists, script order is p5 -> libs -> tabs, files exist.
for (const meta of metas.filter((item) => item.public)) {
  const dir = path.join(dist, 'sketches', meta.id);
  const runtimeFile = path.join(dir, 'index.html');
  if (!fs.existsSync(runtimeFile)) {
    fail(`missing runtime page: sketches/${meta.id}/index.html`);
    continue;
  }
  const html = fs.readFileSync(runtimeFile, 'utf8');
  const scriptSrcs = [...html.matchAll(/<script src="([^"]+)"[^>]*><\/script>/g)].map((m) =>
    m[1].replace(/&amp;/g, '&'),
  );
  const plan = runtimeScriptPlan(registry, meta);
  const expectedLibs = plan.libraries.map((lib) => lib.src);
  const expectedSrcs = [...expectedLibs, ...plan.files.map((file) => `sketches/${meta.id}/${file}`)];
  if (JSON.stringify(scriptSrcs) !== JSON.stringify(expectedSrcs)) {
    fail(`runtime script order mismatch for ${meta.id}: ${JSON.stringify(scriptSrcs)}`);
  }
  if (scriptSrcs[0] !== 'libs/p5.min.js') {
    fail(`runtime for ${meta.id} does not start with p5: ${String(scriptSrcs[0])}`);
  }
  if (!html.includes('<base href="../../">')) {
    fail(`runtime for ${meta.id} is missing <base href="../../">`);
  }
  if (html.includes('5ketch:console') || html.includes('5ketch:capture-thumbnail')) {
    fail(`local bridge leaked into public runtime: ${meta.id}`);
  }
  for (const src of scriptSrcs) {
    if (/^https?:\/\//.test(src)) continue;
    const resolved = path.resolve(dist, src);
    if (!resolved.startsWith(path.resolve(dist) + path.sep)) {
      fail(`runtime script escapes dist in ${meta.id}: ${src}`);
      continue;
    }
    if (!fs.existsSync(resolved)) fail(`missing runtime script ${meta.id}: ${src}`);
  }
  for (const file of meta.files) {
    if (!fs.existsSync(path.join(dir, file))) fail(`missing sketch file in dist: ${meta.id}/${file}`);
  }
  if (fs.existsSync(path.join(dir, 'sketch.json'))) fail(`sketch.json must not be copied: ${meta.id}`);

  const manifestSketch = (manifest.sketches || []).find((item) => item.id === meta.id);
  const expectedThumb = `sketches/${meta.id}/thumb.webp`;
  const hasThumb = manifestSketch?.thumbUrl === expectedThumb;
  if (hasThumb && !fs.existsSync(path.join(dir, 'thumb.webp'))) {
    fail(`missing thumbnail in dist: ${expectedThumb}`);
  }
  const allowed = new Set([
    'index.html',
    ...meta.files,
    ...(hasThumb ? ['thumb.webp'] : []),
  ]);
  for (const file of walkFiles(dir)) {
    const rel = path.relative(dir, file).split(path.sep).join('/');
    if (allowed.has(rel)) continue;
    fail(`unexpected file in dist/sketches/${meta.id}: ${rel}`);
  }
}

// 3b. Shared assets must be copied 1:1 to dist/assets (public bundle lives in dist/_app).
const assetLibrary = listAssetLibrary(root);
const expectedAssets = new Set(assetLibrary.assets.map((asset) => asset.path));
const distAssetsDir = path.join(dist, 'assets');
const distAssetFiles = fs.existsSync(distAssetsDir)
  ? walkFiles(distAssetsDir).map((file) => path.relative(distAssetsDir, file).split(path.sep).join('/'))
  : [];
for (const assetPath of expectedAssets) {
  if (!distAssetFiles.includes(assetPath)) fail(`missing shared asset in dist: assets/${assetPath}`);
}
for (const assetPath of distAssetFiles) {
  if (!expectedAssets.has(assetPath)) fail(`unexpected file in dist/assets: ${assetPath}`);
}

// 4. No sketch.json anywhere in dist.
for (const file of walkFiles(dist)) {
  if (path.basename(file) === 'sketch.json') {
    fail(`sketch.json leaked into dist: ${path.relative(dist, file)}`);
  }
}

// 5. Production app bundle must not contain local editor / API code.
const appSurfaces = [indexFile, ...walkFiles(path.join(dist, '_app')), path.join(dist, 'data', 'sketches.json')];
const appForbidden = [
  'x-5ketch-local',
  '/api/sketches',
  '/api/libs',
  '__preview.html',
  '@codemirror',
  'cm-editor',
  'cm-scroller',
  'EditorView',
  'createSketch',
  'uploadAsset',
  'uploadLibrary',
  'setLibraryVersion',
  'addLibraryFromSketch',
  '/api/libs/from-sketch',
  'quick-pick',
  '5ketch:capture-thumbnail',
  '5ketch:console',
];
for (const file of appSurfaces) {
  if (!fs.existsSync(file)) continue;
  const text = fs.readFileSync(file, 'utf8');
  for (const marker of appForbidden) {
    if (text.includes(marker)) fail(`local/editor marker "${marker}" found in ${path.relative(dist, file)}`);
  }
}

// 6. No private sketch id may appear anywhere in dist.
const textExt = new Set(['.html', '.js', '.mjs', '.css', '.json', '.txt', '.svg', '.map']);
for (const meta of privateMetas) {
  if (meta.id.length < 4) continue;
  for (const file of walkFiles(dist)) {
    if (!textExt.has(path.extname(file).toLowerCase())) continue;
    if (fs.readFileSync(file, 'utf8').includes(meta.id)) {
      fail(`private sketch id "${meta.id}" leaked in ${path.relative(dist, file)}`);
    }
  }
}

if (errors.length > 0) {
  console.error('verify-dist: FAILED');
  for (const error of errors) console.error(`  - ${error}`);
  process.exit(1);
}

console.log(
  `[verify-dist] OK public=${publicIds.size} private-excluded=${privateMetas.length} files=${walkFiles(dist).length}`,
);

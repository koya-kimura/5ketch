import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_LICENSE } from '../shared/licenses.mjs';
import {
  localLibrarySources,
  manifestEntry,
  renderRuntimeHtml,
  runtimeLibs,
  runtimeScriptPlan,
  sortManifest,
} from '../shared/runtime.mjs';
import {
  ASSET_DEPTH_MAX,
  INITIAL_LIB_VERSION,
  findLibraryByFileName,
  bumpLibVersion,
  isAllowedAssetName,
  isAssetDirName,
  isCodeFileName,
  isHttpUrl,
  isJsFileName,
  isLibId,
  isLibBumpType,
  isLibFileName,
  isLibVersion,
  isSketchId,
  localLibFileName,
  makeSketchId,
  normalizeLibVersion,
  normalizeMeta,
  normalizeRegistry,
  parseAssetRelPath,
  sanitizeAssetDirName,
  sanitizeAssetName,
  sanitizeLibFileName,
  sanitizeLibraryId,
  libraryNameFromUrl,
  todayString,
} from '../shared/validate.mjs';

export const LIMITS = {
  codeBytes: 1_000_000,
  assetBytes: 20_000_000,
  libBytes: 8_000_000,
  thumbBytes: 2_000_000,
};

export class StoreError extends Error {
  /**
   * @param {number} status
   * @param {string} code
   * @param {string} [message]
   */
  constructor(status, code, message = code) {
    super(message);
    this.name = 'StoreError';
    this.status = status;
    this.code = code;
  }
}

const DEFAULT_SKETCH = `function setup() {
  createCanvas(windowWidth, windowHeight);
}

function draw() {
  background(0);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
`;

/** @param {string} root */
function realRootOf(root) {
  return fs.existsSync(root) ? fs.realpathSync(root) : root;
}

/**
 * Resolve path segments under rootDir and reject anything that is not strictly
 * inside rootDir (.., absolute paths, separators, null bytes, symlinks).
 * @param {string} rootDir
 * @param {...string} segments
 */
export function resolveInside(rootDir, ...segments) {
  const root = path.resolve(rootDir);
  const realRoot = realRootOf(root);
  for (const segment of segments) {
    if (
      typeof segment !== 'string' ||
      segment.length === 0 ||
      segment === '.' ||
      segment === '..' ||
      segment.includes('/') ||
      segment.includes('\\') ||
      segment.includes('\0')
    ) {
      throw new StoreError(400, 'BAD_PATH', `Invalid path segment: ${String(segment)}`);
    }
  }
  const target = path.resolve(root, ...segments);
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new StoreError(400, 'BAD_PATH', 'Path escapes root');
  }
  let current = root;
  for (let i = 0; i < segments.length; i += 1) {
    current = path.join(current, segments[i]);
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch {
      continue; // does not exist yet: remaining components cannot exist either
    }
    if (stat.isSymbolicLink()) {
      throw new StoreError(400, 'BAD_PATH', 'Symlinks are not allowed');
    }
    const real = fs.realpathSync(current);
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
      throw new StoreError(400, 'BAD_PATH', 'Path escapes root');
    }
    if (i < segments.length - 1 && !stat.isDirectory()) {
      throw new StoreError(400, 'BAD_PATH', 'Parent path is not a directory');
    }
  }
  return target;
}

/** @param {string} file @param {string | Buffer} data */
function writeFileAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/** @param {string} file @param {unknown} value */
function writeJsonAtomic(file, value) {
  writeFileAtomic(file, `${JSON.stringify(value, null, 2)}\n`);
}

/**
 * Keep a copy of each released library version under libs/history/<id>/<version>.js.
 * History is best-effort and never served by the app.
 * @param {string} root
 * @param {string} libraryId
 * @param {unknown} version
 * @param {Buffer | null} buffer
 */
function archiveLibraryVersion(root, libraryId, version, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) return;
  if (!isLibId(libraryId)) return;
  const normalized = normalizeLibVersion(version);
  if (!isLibVersion(normalized)) return;
  try {
    writeFileAtomic(resolveInside(root, 'libs', 'history', libraryId, `${normalized}.js`), buffer);
  } catch {
    // History must never block a library update.
  }
}

function defaultRegistry() {
  return {
    libraries: [
      { id: 'p5', name: 'p5.js', src: 'libs/p5.min.js', version: '1.11.13', builtin: true },
    ],
  };
}

/** @param {string} root */
export function readRegistry(root) {
  const registryFile = resolveInside(root, 'libs', 'registry.json');
  if (!fs.existsSync(registryFile)) return normalizeRegistry(defaultRegistry());
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(registryFile, 'utf8'));
  } catch {
    throw new StoreError(500, 'BAD_REGISTRY', 'libs/registry.json is not valid JSON');
  }
  return normalizeRegistry(raw);
}

/** @param {string} root @param {unknown} registry */
function writeRegistry(root, registry) {
  const registryFile = resolveInside(root, 'libs', 'registry.json');
  writeJsonAtomic(registryFile, normalizeRegistry(registry));
}

/** @param {string} root */
export function listSketchIds(root) {
  const sketchesDir = resolveInside(root, 'sketches');
  if (!fs.existsSync(sketchesDir)) return [];
  const ids = [];
  for (const entry of fs.readdirSync(sketchesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isSketchId(entry.name)) continue;
    const metaFile = resolveInside(root, 'sketches', entry.name, 'sketch.json');
    try {
      if (fs.lstatSync(metaFile).isFile()) ids.push(entry.name);
    } catch {
      // not a sketch directory
    }
  }
  return ids.sort();
}

/** @param {string} root @param {string} id */
function writeSketchMeta(root, meta) {
  const metaFile = resolveInside(root, 'sketches', meta.id, 'sketch.json');
  writeJsonAtomic(metaFile, meta);
}

/** @param {string} root @param {string} id */
export function readSketchMeta(root, id) {
  if (!isSketchId(id)) throw new StoreError(400, 'BAD_SKETCH_ID', 'Invalid sketch id');
  const dir = resolveInside(root, 'sketches', id);
  let dirStat;
  try {
    dirStat = fs.lstatSync(dir);
  } catch {
    throw new StoreError(404, 'SKETCH_NOT_FOUND', `Sketch not found: ${id}`);
  }
  if (!dirStat.isDirectory()) throw new StoreError(404, 'SKETCH_NOT_FOUND', `Sketch not found: ${id}`);
  const metaFile = resolveInside(root, 'sketches', id, 'sketch.json');
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
  } catch (error) {
    if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
      throw new StoreError(404, 'SKETCH_NOT_FOUND', `Sketch has no sketch.json: ${id}`);
    }
    throw new StoreError(500, 'BAD_META', `sketch.json is invalid: ${id}`);
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new StoreError(500, 'BAD_META', `sketch.json is invalid: ${id}`);
  }
  return normalizeMeta(parsed, {
    id,
    files: Array.isArray(parsed.files) ? parsed.files : undefined,
  });
}

/**
 * @param {string} root
 * @param {string} id
 */
export function getSketchDetail(root, id) {
  const meta = readSketchMeta(root, id);
  /** @type {Record<string, string>} */
  const files = {};
  for (const name of meta.files) {
    if (!isCodeFileName(name)) continue;
    const file = resolveInside(root, 'sketches', id, name);
    try {
      const stat = fs.lstatSync(file);
      files[name] = stat.isFile() ? fs.readFileSync(file, 'utf8') : '';
    } catch {
      files[name] = '';
    }
  }
  return { meta, files };
}

/**
 * @param {string} root
 * @param {{ title?: string, date?: Date }} [options]
 */
export function createSketch(root, { title = '', date = new Date() } = {}) {
  const existingIds = new Set(listSketchIds(root));
  const id = makeSketchId(title, existingIds, date);
  const sketchesDir = resolveInside(root, 'sketches');
  fs.mkdirSync(sketchesDir, { recursive: true });
  const dir = resolveInside(root, 'sketches', id);
  fs.mkdirSync(dir);

  let template = DEFAULT_SKETCH;
  try {
    const templateFile = resolveInside(root, 'sketches', '_template', 'sketch.js');
    if (fs.existsSync(templateFile) && fs.lstatSync(templateFile).isFile()) {
      template = fs.readFileSync(templateFile, 'utf8');
    }
  } catch {
    // fall back to embedded template
  }

  const meta = normalizeMeta(
    {
      title: typeof title === 'string' && title.trim() ? title.trim() : 'untitled',
      createdAt: todayString(date),
      tags: [],
      license: DEFAULT_LICENSE,
      public: false,
      showCode: true,
      libraries: [],
      files: ['sketch.js'],
    },
    { id, date },
  );
  writeFileAtomic(resolveInside(root, 'sketches', id, 'sketch.js'), template);
  writeSketchMeta(root, meta);
  return getSketchDetail(root, id);
}

/**
 * Update metadata. `files` and `id` are owned by the file APIs and never changed here.
 * @param {string} root
 * @param {string} id
 * @param {Record<string, unknown>} input
 */
export function saveSketchMeta(root, id, input) {
  const existing = readSketchMeta(root, id);
  const registry = readRegistry(root);
  const known = new Set(registry.libraries.map((entry) => entry.id));
  const next = normalizeMeta(
    { ...existing, ...(input && typeof input === 'object' ? input : {}), files: existing.files },
    { id, existing },
  );
  // p5 is implicit (always first) and unknown ids are dropped.
  next.libraries = next.libraries.filter((libId) => libId !== 'p5' && known.has(libId));
  writeSketchMeta(root, next);
  return next;
}

/** @param {string} root @param {string} id */
export function deleteSketch(root, id) {
  const meta = readSketchMeta(root, id);
  const dir = resolveInside(root, 'sketches', meta.id);
  fs.rmSync(dir, { recursive: true, force: false });
}

/**
 * @param {string} root
 * @param {string} id
 * @param {string} name
 * @param {string} content
 */
export function saveSketchFile(root, id, name, content) {
  if (!isCodeFileName(name)) throw new StoreError(400, 'BAD_FILE_NAME', 'Invalid code file name');
  const meta = readSketchMeta(root, id);
  if (!meta.files.includes(name)) throw new StoreError(404, 'FILE_NOT_FOUND', `Not a tab: ${name}`);
  if (typeof content !== 'string') throw new StoreError(400, 'BAD_CONTENT', 'Content must be text');
  if (Buffer.byteLength(content) > LIMITS.codeBytes) throw new StoreError(413, 'TOO_LARGE', 'File is too large');
  writeFileAtomic(resolveInside(root, 'sketches', id, name), content);
  return { ok: true };
}

/**
 * @param {string} root
 * @param {string} id
 * @param {{ name?: string, content?: string }} [options]
 */
export function createSketchFile(root, id, { name, content } = {}) {
  const meta = readSketchMeta(root, id);
  let fileName = name;
  if (fileName === undefined || fileName === null || fileName === '') {
    let n = 1;
    do {
      fileName = `tab_${n}.js`;
      n += 1;
    } while (meta.files.includes(fileName) || fs.existsSync(resolveInside(root, 'sketches', id, fileName)));
  }
  if (!isCodeFileName(fileName)) throw new StoreError(400, 'BAD_FILE_NAME', 'Invalid code file name');
  const target = resolveInside(root, 'sketches', id, fileName);
  if (meta.files.includes(fileName) || fs.existsSync(target)) {
    throw new StoreError(409, 'FILE_EXISTS', `File already exists: ${fileName}`);
  }
  const text = typeof content === 'string' ? content : `// ${fileName}\n`;
  if (Buffer.byteLength(text) > LIMITS.codeBytes) throw new StoreError(413, 'TOO_LARGE', 'File is too large');
  writeFileAtomic(target, text);
  meta.files.push(fileName);
  writeSketchMeta(root, meta);
  return { meta, name: fileName, content: text };
}

/**
 * @param {string} root
 * @param {string} id
 * @param {string} name
 * @param {string} to
 */
export function renameSketchFile(root, id, name, to) {
  if (!isCodeFileName(name) || !isCodeFileName(to)) {
    throw new StoreError(400, 'BAD_FILE_NAME', 'Invalid code file name');
  }
  const meta = readSketchMeta(root, id);
  const index = meta.files.indexOf(name);
  if (index === -1) throw new StoreError(404, 'FILE_NOT_FOUND', `Not a tab: ${name}`);
  if (name === to) return meta;
  if (meta.files.includes(to)) throw new StoreError(409, 'FILE_EXISTS', `File already exists: ${to}`);
  const fromPath = resolveInside(root, 'sketches', id, name);
  const toPath = resolveInside(root, 'sketches', id, to);
  if (fs.existsSync(toPath)) throw new StoreError(409, 'FILE_EXISTS', `File already exists: ${to}`);
  try {
    if (!fs.lstatSync(fromPath).isFile()) throw new StoreError(404, 'FILE_NOT_FOUND');
    fs.renameSync(fromPath, toPath);
  } catch (error) {
    if (error instanceof StoreError) throw error;
    throw new StoreError(404, 'FILE_NOT_FOUND', `File not found: ${name}`);
  }
  meta.files[index] = to;
  writeSketchMeta(root, meta);
  return meta;
}

/** @param {string} root @param {string} id @param {string} name */
export function deleteSketchFile(root, id, name) {
  if (!isCodeFileName(name)) throw new StoreError(400, 'BAD_FILE_NAME', 'Invalid code file name');
  const meta = readSketchMeta(root, id);
  const index = meta.files.indexOf(name);
  if (index === -1) throw new StoreError(404, 'FILE_NOT_FOUND', `Not a tab: ${name}`);
  if (meta.files.length <= 1) throw new StoreError(409, 'LAST_FILE', 'A sketch needs at least one file');
  meta.files.splice(index, 1);
  const file = resolveInside(root, 'sketches', id, name);
  try {
    fs.unlinkSync(file);
  } catch (error) {
    if (!(error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT')) throw error;
  }
  writeSketchMeta(root, meta);
  return meta;
}

/** @param {string} root @param {string} id */
export function hasSketchThumbnail(root, id) {
  if (!isSketchId(id)) return false;
  try {
    const file = resolveInside(root, 'sketches', id, 'thumb.webp');
    return fs.lstatSync(file).isFile();
  } catch {
    return false;
  }
}

/**
 * Store a captured gallery thumbnail (WebP). Generated by scripts/capture-thumbnails.mjs.
 * @param {string} root
 * @param {string} id
 * @param {Buffer} buffer
 */
export function saveSketchThumbnail(root, id, buffer) {
  readSketchMeta(root, id); // sketch must exist
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new StoreError(400, 'EMPTY_FILE', 'Empty thumbnail');
  if (buffer.length > LIMITS.thumbBytes) throw new StoreError(413, 'TOO_LARGE', 'Thumbnail is too large');
  if (
    buffer.length < 12 ||
    buffer.toString('ascii', 0, 4) !== 'RIFF' ||
    buffer.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    throw new StoreError(400, 'BAD_THUMBNAIL', 'Thumbnail must be a WebP image');
  }
  writeFileAtomic(resolveInside(root, 'sketches', id, 'thumb.webp'), buffer);
  return { path: `sketches/${id}/thumb.webp`, size: buffer.length };
}

/* ------------------------------------------------------------------ *
 * Shared assets (assets/**) — one library for every sketch
 * ------------------------------------------------------------------ */

/**
 * Collect every valid folder/file under the shared assets root.
 * @param {string} root
 * @returns {{ folders: string[], assets: Array<{ name: string, path: string, size: number }> }}
 */
export function listAssetLibrary(root) {
  const rootDir = resolveInside(root, 'assets');
  /** @type {string[]} */
  const folders = [];
  /** @type {Array<{ name: string, path: string, size: number }>} */
  const assets = [];
  if (!fs.existsSync(rootDir)) return { folders, assets };

  /** @param {string} dir @param {string} relDir */
  function walk(dir, relDir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (!isAssetDirName(entry.name) || rel.split('/').length > ASSET_DEPTH_MAX - 1) continue;
        folders.push(rel);
        try {
          walk(resolveInside(root, 'assets', ...rel.split('/')), rel);
        } catch {
          // ignore directories that vanished or are invalid
        }
        continue;
      }
      if (!entry.isFile() || !isAllowedAssetName(entry.name)) continue;
      try {
        const stat = fs.lstatSync(resolveInside(root, 'assets', ...rel.split('/')));
        if (stat.isFile()) assets.push({ name: entry.name, path: rel, size: stat.size });
      } catch {
        // ignore disappearing entries
      }
    }
  }

  walk(rootDir, '');
  folders.sort((a, b) => a.localeCompare(b));
  assets.sort((a, b) => a.path.localeCompare(b.path));
  return { folders, assets };
}

/**
 * Normalize a folder path input into sanitized directory segments.
 * @param {unknown} input
 * @returns {string[]}
 */
function normalizeAssetFolderInput(input) {
  if (input === undefined || input === null) return [];
  if (typeof input !== 'string') throw new StoreError(400, 'BAD_ASSET_PATH', 'Invalid folder path');
  let value = input.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (value.startsWith('assets/')) value = value.slice('assets/'.length);
  value = value.replace(/\/+$/, '');
  if (!value) return [];
  const parts = value.split('/');
  if (parts.some((part) => !part || part === '.' || part === '..')) {
    throw new StoreError(400, 'BAD_ASSET_PATH', 'Invalid folder path');
  }
  if (parts.length > ASSET_DEPTH_MAX - 1) throw new StoreError(400, 'BAD_ASSET_PATH', 'Folder path is too deep');
  return parts.map((part) => sanitizeAssetDirName(part));
}

/**
 * Upload into the shared library (optionally inside a folder path).
 * @param {string} root
 * @param {string} folderInput  relative folder under assets/ ('' = root)
 * @param {string} originalName
 * @param {Buffer} buffer
 */
export function uploadAsset(root, folderInput, originalName, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new StoreError(400, 'EMPTY_FILE', 'Empty upload');
  if (buffer.length > LIMITS.assetBytes) throw new StoreError(413, 'TOO_LARGE', 'Asset is too large');
  const folder = normalizeAssetFolderInput(folderInput);
  const safeName = sanitizeAssetName(originalName);
  if (isJsFileName(safeName)) throw new StoreError(415, 'USE_CODE_UPLOAD', 'JS files are added as code tabs');
  const ext = path.extname(safeName).toLowerCase();
  if (!isAllowedAssetName(safeName)) {
    throw new StoreError(415, 'UNSUPPORTED_TYPE', `Unsupported asset type: ${ext || safeName}`);
  }
  const dir = resolveInside(root, 'assets', ...folder);
  fs.mkdirSync(dir, { recursive: true });
  let finalName = safeName;
  let n = 2;
  while (fs.existsSync(resolveInside(root, 'assets', ...folder, finalName))) {
    const stem = safeName.slice(0, safeName.length - ext.length).slice(0, 74);
    finalName = `${stem}-${n}${ext}`;
    n += 1;
  }
  writeFileAtomic(resolveInside(root, 'assets', ...folder, finalName), buffer);
  return { name: finalName, path: [...folder, finalName].join('/'), size: buffer.length };
}

/**
 * Create a folder (and missing parents) under the shared assets root.
 * @param {string} root
 * @param {unknown} rawPath
 */
export function createAssetFolder(root, rawPath) {
  const folder = normalizeAssetFolderInput(rawPath);
  if (folder.length === 0) throw new StoreError(400, 'BAD_ASSET_PATH', 'Folder path is required');
  const target = resolveInside(root, 'assets', ...folder);
  if (fs.existsSync(target)) throw new StoreError(409, 'FOLDER_EXISTS', `Folder already exists: ${folder.join('/')}`);
  try {
    fs.mkdirSync(target, { recursive: true });
  } catch {
    throw new StoreError(409, 'PATH_CONFLICT', 'Cannot create folder at that path');
  }
  return { path: folder.join('/') };
}

/**
 * Locate an existing asset or folder strictly inside the shared assets root.
 * @param {string} root
 * @param {unknown} rawPath
 */
function existingAssetSource(root, rawPath) {
  const segments = parseAssetRelPath(typeof rawPath === 'string' ? rawPath : '');
  if (!segments) throw new StoreError(400, 'BAD_ASSET_PATH', 'Invalid asset path');
  if (segments.slice(0, -1).some((segment) => !isAssetDirName(segment))) {
    throw new StoreError(400, 'BAD_ASSET_PATH', 'Invalid asset path');
  }
  const last = segments[segments.length - 1];
  if (!isAllowedAssetName(last) && !isAssetDirName(last)) {
    throw new StoreError(400, 'BAD_ASSET_PATH', 'Invalid asset path');
  }
  const disk = resolveInside(root, 'assets', ...segments);
  let stat;
  try {
    stat = fs.lstatSync(disk);
  } catch {
    throw new StoreError(404, 'ASSET_NOT_FOUND', `Asset not found: ${segments.join('/')}`);
  }
  const rel = segments.join('/');
  if (stat.isDirectory()) {
    if (!isAssetDirName(last)) throw new StoreError(404, 'ASSET_NOT_FOUND', `Asset not found: ${rel}`);
    return { rel, disk, kind: 'folder', stat };
  }
  if (stat.isFile() && isAllowedAssetName(last)) {
    return { rel, disk, kind: 'file', stat };
  }
  throw new StoreError(404, 'ASSET_NOT_FOUND', `Asset not found: ${rel}`);
}

/**
 * Normalize a destination path for a rename/move.
 * @param {unknown} input
 * @param {'file' | 'folder'} kind
 */
function normalizeAssetTarget(input, kind) {
  if (typeof input !== 'string' || !input.trim()) {
    throw new StoreError(400, 'BAD_ASSET_PATH', 'Destination path is required');
  }
  let value = input.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (value.startsWith('assets/')) value = value.slice('assets/'.length);
  value = value.replace(/\/+$/, '');
  if (!value) throw new StoreError(400, 'BAD_ASSET_PATH', 'Destination path is required');
  const parts = value.split('/');
  if (parts.length > ASSET_DEPTH_MAX || parts.some((part) => !part || part === '.' || part === '..')) {
    throw new StoreError(400, 'BAD_ASSET_PATH', 'Invalid destination path');
  }
  if (kind === 'file') {
    const folder = parts.slice(0, -1).map((part) => sanitizeAssetDirName(part));
    const safeName = sanitizeAssetName(parts[parts.length - 1]);
    if (isJsFileName(safeName)) throw new StoreError(415, 'USE_CODE_UPLOAD', 'JS files are added as code tabs');
    const ext = path.extname(safeName).toLowerCase();
    if (!isAllowedAssetName(safeName)) {
      throw new StoreError(415, 'UNSUPPORTED_TYPE', `Unsupported asset type: ${ext || safeName}`);
    }
    return [...folder, safeName];
  }
  if (parts.length > ASSET_DEPTH_MAX - 1) throw new StoreError(400, 'BAD_ASSET_PATH', 'Folder path is too deep');
  return parts.map((part) => sanitizeAssetDirName(part));
}

/** @param {string} value */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Reference matcher for `assets/<relPath>`. Folder paths match the trailing
 * slash so every asset beneath the folder is matched.
 * @param {string} relPath
 * @param {'file' | 'folder'} kind
 */
function assetRefRegex(relPath, kind) {
  const escaped = escapeRegExp(`assets/${relPath}`);
  if (kind === 'folder') return new RegExp(`(?<![A-Za-z0-9_-])${escaped}/`, 'g');
  return new RegExp(`(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_./-])`, 'g');
}

/**
 * Rewrite asset path references in every sketch code file (static string
 * references only; dynamic concatenation is not tracked).
 * @param {string} root
 * @param {string} fromRel
 * @param {string} toRel
 * @param {'file' | 'folder'} kind
 */
function rewriteAssetReferences(root, fromRel, toRel, kind) {
  const regex = assetRefRegex(fromRel, kind);
  const replacement = kind === 'folder' ? `assets/${toRel}/` : `assets/${toRel}`;
  /** @type {Array<{ sketchId: string, file: string, content: string }>} */
  const filesUpdated = [];
  let referenceCount = 0;

  for (const sketchId of listSketchIds(root)) {
    let meta;
    try {
      meta = readSketchMeta(root, sketchId);
    } catch {
      continue;
    }
    for (const file of meta.files) {
      if (!isCodeFileName(file)) continue;
      const filePath = resolveInside(root, 'sketches', sketchId, file);
      let content;
      try {
        if (!fs.lstatSync(filePath).isFile()) continue;
        content = fs.readFileSync(filePath, 'utf8');
      } catch {
        continue;
      }
      regex.lastIndex = 0;
      const matches = content.match(regex);
      if (!matches) continue;
      regex.lastIndex = 0;
      const updated = content.replace(regex, () => replacement);
      if (updated === content) continue;
      writeFileAtomic(filePath, updated);
      referenceCount += matches.length;
      filesUpdated.push({ sketchId, file, content: updated });
    }
  }
  return { filesUpdated, referenceCount };
}

/**
 * Rename or move a shared asset or folder. References like `assets/old/...`
 * in all sketch code files are rewritten to the new path.
 * @param {string} root
 * @param {unknown} fromInput
 * @param {unknown} toInput
 */
export function renameAssetPath(root, fromInput, toInput) {
  const source = existingAssetSource(root, fromInput);
  const targetSegments = normalizeAssetTarget(toInput, source.kind);
  const to = targetSegments.join('/');
  if (to === source.rel) {
    return { from: source.rel, to, kind: source.kind, referencesUpdated: [], referenceCount: 0 };
  }
  if (source.kind === 'folder' && to.startsWith(`${source.rel}/`)) {
    throw new StoreError(400, 'BAD_TARGET', 'Cannot move a folder into itself');
  }
  const targetDisk = resolveInside(root, 'assets', ...targetSegments);
  if (fs.existsSync(targetDisk)) throw new StoreError(409, 'ASSET_EXISTS', `Destination already exists: ${to}`);
  try {
    fs.mkdirSync(path.dirname(targetDisk), { recursive: true });
    fs.renameSync(source.disk, targetDisk);
  } catch (error) {
    const code = error && /** @type {NodeJS.ErrnoException} */ (error).code;
    if (code === 'ENOTDIR' || code === 'EEXIST' || code === 'ENOTEMPTY' || code === 'EISDIR') {
      throw new StoreError(409, 'PATH_CONFLICT', 'Cannot move to that path');
    }
    throw error;
  }
  const { filesUpdated, referenceCount } = rewriteAssetReferences(root, source.rel, to, source.kind);
  return {
    from: source.rel,
    to,
    kind: source.kind,
    referencesUpdated: filesUpdated,
    referenceCount,
  };
}

/**
 * Which sketches reference an asset or any asset under a folder (static code paths)?
 * @param {string} root
 * @param {unknown} rawPath
 */
export function assetUsage(root, rawPath) {
  const source = existingAssetSource(root, rawPath);
  const regex = assetRefRegex(source.rel, source.kind);
  /** @type {Array<{ id: string, title: string, files: string[], count: number }>} */
  const usedBy = [];
  let references = 0;

  for (const sketchId of listSketchIds(root)) {
    let meta;
    try {
      meta = readSketchMeta(root, sketchId);
    } catch {
      continue;
    }
    /** @type {string[]} */
    const files = [];
    let count = 0;
    for (const file of meta.files) {
      if (!isCodeFileName(file)) continue;
      try {
        const filePath = resolveInside(root, 'sketches', sketchId, file);
        if (!fs.lstatSync(filePath).isFile()) continue;
        const content = fs.readFileSync(filePath, 'utf8');
        regex.lastIndex = 0;
        const matches = content.match(regex);
        if (!matches) continue;
        files.push(file);
        count += matches.length;
      } catch {
        // ignore unreadable files
      }
    }
    if (count > 0) {
      usedBy.push({ id: sketchId, title: meta.title, files, count });
      references += count;
    }
  }
  return { path: source.rel, kind: source.kind, usedBy, total: usedBy.length, references };
}

/**
 * Delete a shared asset or folder (recursive). Usage warnings are UI-side.
 * @param {string} root
 * @param {unknown} rawPath
 */
export function deleteAssetPath(root, rawPath) {
  const source = existingAssetSource(root, rawPath);
  if (source.kind === 'folder') fs.rmSync(source.disk, { recursive: true, force: false });
  else fs.unlinkSync(source.disk);
  return { path: source.rel, kind: source.kind };
}

/**
 * Register or update a local library file from an upload.
 * @param {string} root
 * @param {string} originalName
 * @param {Buffer} buffer
 * @param {'patch' | 'minor' | 'major'} [bump]
 */
export function addLocalLibrary(root, originalName, buffer, bump = 'patch') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw new StoreError(400, 'EMPTY_FILE', 'Empty upload');
  if (buffer.length > LIMITS.libBytes) throw new StoreError(413, 'TOO_LARGE', 'Library is too large');
  if (!isLibBumpType(bump)) throw new StoreError(400, 'BAD_BUMP', 'Bump must be patch, minor or major');
  const fileName = sanitizeLibFileName(originalName);
  if (!isLibFileName(fileName)) throw new StoreError(400, 'BAD_FILE_NAME', 'Invalid library file name');
  const registry = readRegistry(root);
  const existing = findLibraryByFileName(registry.libraries, fileName);
  if (fileName === 'p5.js' || (existing && existing.builtin)) {
    throw new StoreError(409, 'RESERVED_NAME', 'Built-in library files cannot be overwritten');
  }
  const targetFileName = (existing && localLibFileName(existing.src)) || fileName;
  const target = resolveInside(root, 'libs', targetFileName);
  if (existing) {
    let current = null;
    try {
      current = fs.readFileSync(target);
    } catch {
      current = null;
    }
    if (current && current.equals(buffer)) {
      archiveLibraryVersion(root, existing.id, existing.version, current);
      if (existing.retired) {
        delete existing.retired;
        writeRegistry(root, registry);
        const normalized = normalizeRegistry(registry);
        const entry = normalized.libraries.find((item) => item.id === existing.id) || existing;
        return { registry: normalized, entry, updated: true, changed: false };
      }
      return { registry, entry: existing, updated: true, changed: false };
    }
    if (current) archiveLibraryVersion(root, existing.id, existing.version, current);
    writeFileAtomic(target, buffer);
    existing.version = bumpLibVersion(existing.version, bump);
    archiveLibraryVersion(root, existing.id, existing.version, buffer);
    delete existing.retired;
    writeRegistry(root, registry);
    const normalized = normalizeRegistry(registry);
    const entry = normalized.libraries.find((item) => item.id === existing.id) || existing;
    return { registry: normalized, entry, updated: true, changed: true };
  }
  const id = sanitizeLibraryId(fileName, new Set(registry.libraries.map((entry) => entry.id)));
  const entry = { id, name: fileName, src: `libs/${fileName}`, version: INITIAL_LIB_VERSION, builtin: false };
  writeFileAtomic(target, buffer);
  archiveLibraryVersion(root, id, INITIAL_LIB_VERSION, buffer);
  registry.libraries.push(entry);
  writeRegistry(root, registry);
  const normalized = normalizeRegistry(registry);
  return {
    registry: normalized,
    entry: normalized.libraries.find((item) => item.id === id) || entry,
    updated: false,
    changed: true,
  };
}

/**
 * Register (or update) a library from one of a sketch's saved code files.
 * @param {string} root
 * @param {string} sketchId
 * @param {string} fileName
 */
export function addLibraryFromSketch(root, sketchId, fileName, bump = 'patch') {
  if (!isSketchId(sketchId)) throw new StoreError(400, 'BAD_SKETCH_ID', 'Invalid sketch id');
  if (!isCodeFileName(fileName)) throw new StoreError(400, 'BAD_FILE_NAME', 'Invalid code file name');
  const meta = readSketchMeta(root, sketchId);
  if (!meta.files.includes(fileName)) {
    throw new StoreError(404, 'FILE_NOT_FOUND', `Not a tab: ${fileName}`);
  }
  const file = resolveInside(root, 'sketches', sketchId, fileName);
  let stat;
  try {
    stat = fs.lstatSync(file);
  } catch {
    throw new StoreError(404, 'FILE_NOT_FOUND', `File not found: ${fileName}`);
  }
  if (!stat.isFile()) throw new StoreError(404, 'FILE_NOT_FOUND', `File not found: ${fileName}`);
  if (stat.size > LIMITS.libBytes) throw new StoreError(413, 'TOO_LARGE', 'Library is too large');
  const buffer = fs.readFileSync(file);
  const result = addLocalLibrary(root, fileName, buffer, bump);
  return { ...result, source: { sketchId, file: fileName } };
}

/**
 * @param {string} root
 * @param {string} url
 * @param {string} [name]
 */
export function addRemoteLibrary(root, url, name = '') {
  const value = typeof url === 'string' ? url.trim() : '';
  if (!isHttpUrl(value)) throw new StoreError(400, 'BAD_URL', 'URL must start with http:// or https://');
  const parsed = new URL(value);
  if (parsed.username || parsed.password) throw new StoreError(400, 'BAD_URL', 'Credentials in URL are not allowed');
  const registry = readRegistry(root);
  const displayName = (typeof name === 'string' && name.trim() ? name.trim() : libraryNameFromUrl(value)).slice(0, 80);
  const id = sanitizeLibraryId(displayName || 'library', new Set(registry.libraries.map((entry) => entry.id)));
  const entry = { id, name: displayName || 'library', url: value, builtin: false };
  registry.libraries.push(entry);
  writeRegistry(root, registry);
  return { registry: normalizeRegistry(registry), entry };
}

/**
 * Set an explicit MAJOR.MINOR.PATCH version for a non-builtin library.
 * @param {string} root
 * @param {string} id
 * @param {unknown} rawVersion
 */
export function setLibraryVersion(root, id, rawVersion) {
  if (!isLibId(id)) throw new StoreError(400, 'BAD_LIB_ID', 'Invalid library id');
  const version = typeof rawVersion === 'string' ? rawVersion.trim() : '';
  if (!isLibVersion(version)) throw new StoreError(400, 'BAD_VERSION', 'Version must be MAJOR.MINOR.PATCH');
  const registry = readRegistry(root);
  const entry = registry.libraries.find((item) => item.id === id);
  if (!entry) throw new StoreError(404, 'LIB_NOT_FOUND', `Library not found: ${id}`);
  if (entry.builtin) throw new StoreError(403, 'BUILTIN_LIBRARY', 'Built-in libraries cannot be changed');
  if (entry.src) {
    const fileName = localLibFileName(entry.src);
    if (fileName) {
      try {
        const buffer = fs.readFileSync(resolveInside(root, 'libs', fileName));
        archiveLibraryVersion(root, entry.id, entry.version, buffer);
        archiveLibraryVersion(root, entry.id, version, buffer);
      } catch {
        // Missing source file does not block a version label change.
      }
    }
  }
  entry.version = version;
  writeRegistry(root, registry);
  const normalized = normalizeRegistry(registry);
  return {
    registry: normalized,
    entry: normalized.libraries.find((item) => item.id === id) || entry,
  };
}

/**
 * Remove a library from the LIBRARY panel.
 * If any sketch still enables it, keep the snapshot file and a retired registry entry
 * so those sketches keep running and keep passing metadata validation.
 * Unused local libraries are deleted completely.
 * @param {string} root
 * @param {string} id
 * @returns {{ registry: { libraries: LibraryEntry[] }, retired: boolean, usedBy: number }}
 */
export function removeLibrary(root, id) {
  if (!isLibId(id)) throw new StoreError(400, 'BAD_LIB_ID', 'Invalid library id');
  const registry = readRegistry(root);
  const entry = registry.libraries.find((item) => item.id === id);
  if (!entry) throw new StoreError(404, 'LIB_NOT_FOUND', `Library not found: ${id}`);
  if (entry.builtin) throw new StoreError(403, 'BUILTIN_LIBRARY', 'Built-in libraries cannot be removed');

  let usedBy = 0;
  for (const sketchId of listSketchIds(root)) {
    let meta;
    try {
      meta = readSketchMeta(root, sketchId);
    } catch {
      continue;
    }
    if (meta.libraries.includes(id)) usedBy += 1;
  }

  if (usedBy > 0) {
    entry.retired = true;
    writeRegistry(root, registry);
    return { registry: normalizeRegistry(registry), retired: true, usedBy };
  }

  registry.libraries = registry.libraries.filter((item) => item.id !== id);
  if (entry.src) {
    const fileName = localLibFileName(entry.src);
    const stillUsed = registry.libraries.some((item) => item.src === entry.src);
    if (fileName && !stillUsed) {
      try {
        const file = resolveInside(root, 'libs', fileName);
        if (fs.lstatSync(file).isFile()) fs.unlinkSync(file);
      } catch {
        // already gone
      }
    }
  }
  writeRegistry(root, registry);
  return { registry: normalizeRegistry(registry), retired: false, usedBy: 0 };
}

/**
 * @param {string} root
 * @param {{ mode?: 'dev' | 'public' }} [options]
 */
export function buildManifest(root, { mode = 'dev' } = {}) {
  const sketches = [];
  const registry = readRegistry(root);
  for (const id of listSketchIds(root)) {
    const meta = readSketchMeta(root, id);
    if (mode === 'public' && !meta.public) continue;
    const previewUrl =
      mode === 'public' ? `sketches/${id}/index.html` : `sketches/${id}/__preview.html`;
    const thumbUrl = hasSketchThumbnail(root, id) ? `sketches/${id}/thumb.webp` : null;
    const localLibraries = localLibrarySources(runtimeLibs(registry, meta.libraries, meta.files));
    sketches.push(manifestEntry(meta, { previewUrl, thumbUrl, localLibraries }));
  }
  sketches.sort(sortManifest);
  return { sketches };
}

/** @param {string} root @param {string} id */
export function buildRuntimePreviewHtml(root, id) {
  const meta = readSketchMeta(root, id);
  const registry = readRegistry(root);
  // Dev preview uses the unminified p5.js build: only that build includes the
  // Friendly Error System (p5.min.js strips parameter validation and warnings).
  const hasDevP5 = fs.existsSync(resolveInside(root, 'libs', 'p5.js'));
  const plan = runtimeScriptPlan(registry, meta);
  const libs = plan.libraries.map((lib) =>
    hasDevP5 && lib.id === 'p5' && lib.src === 'libs/p5.min.js' ? { ...lib, src: 'libs/p5.js' } : lib,
  );
  return renderRuntimeHtml({
    id,
    title: meta.title,
    libraries: libs,
    files: plan.files,
    thumbnailBridge: true,
    consoleBridge: true,
  });
}

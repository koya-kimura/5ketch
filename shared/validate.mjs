import { DEFAULT_LICENSE, getLicense } from './licenses.mjs';

export const SKETCH_ID_RE = /^[a-z0-9][a-z0-9-]{1,62}$/;
export const CODE_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}\.js$/;
export const LIB_ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;
export const LIB_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.js$/;
export const LIB_VERSION_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const INITIAL_LIB_VERSION = '0.1.0';
export const ASSET_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/;

export const ASSET_EXTS = [
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
  '.ttf',
  '.otf',
  '.woff',
  '.woff2',
  '.json',
  '.csv',
  '.txt',
  '.frag',
  '.vert',
  '.glsl',
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.mp4',
  '.webm',
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** @param {unknown} value */
export function isSketchId(value) {
  return typeof value === 'string' && SKETCH_ID_RE.test(value);
}

/** @param {unknown} value */
export function isCodeFileName(value) {
  return typeof value === 'string' && CODE_FILE_RE.test(value);
}

/** @param {unknown} value */
export function isLibId(value) {
  return typeof value === 'string' && LIB_ID_RE.test(value);
}

/** @param {unknown} value */
export function isLibFileName(value) {
  return typeof value === 'string' && LIB_FILE_RE.test(value);
}

/** @param {unknown} value */
export function isLibVersion(value) {
  return typeof value === 'string' && value.length <= 24 && LIB_VERSION_RE.test(value);
}

/** @param {unknown} value @returns {string} */
export function normalizeLibVersion(value) {
  return isLibVersion(value) ? value : INITIAL_LIB_VERSION;
}

/** @param {unknown} value @returns {boolean} */
export function isLibBumpType(value) {
  return value === 'patch' || value === 'minor' || value === 'major';
}

/**
 * Bump a MAJOR.MINOR.PATCH version by patch / minor / major.
 * @param {unknown} value
 * @param {unknown} [kind]
 * @returns {string}
 */
export function bumpLibVersion(value, kind = 'patch') {
  if (!isLibBumpType(kind)) return bumpLibVersion(value, 'patch');
  const [major, minor, patch] = normalizeLibVersion(value).split('.').map(Number);
  if (kind === 'major') return `${major + 1}.0.0`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

/**
 * Increment the PATCH component of a MAJOR.MINOR.PATCH version.
 * @param {unknown} value
 * @returns {string}
 */
export function bumpLibPatchVersion(value) {
  return bumpLibVersion(value, 'patch');
}

/** @param {unknown} value */
export function isAssetName(value) {
  return typeof value === 'string' && ASSET_NAME_RE.test(value);
}

export const ASSET_DIR_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,40}$/;
export const ASSET_DEPTH_MAX = 8;

/** @param {unknown} value */
export function isAssetDirName(value) {
  return typeof value === 'string' && ASSET_DIR_RE.test(value);
}

/** @param {unknown} value */
export function isAllowedAssetName(value) {
  if (!isAssetName(value)) return false;
  const dot = value.lastIndexOf('.');
  if (dot <= 0) return false;
  return ASSET_EXTS.includes(value.slice(dot).toLowerCase());
}

/** Folder segment sanitizer for shared assets (letters, digits, _ and - only). */
export function sanitizeAssetDirName(original) {
  return sanitizeToken(original, 'folder', 40, '_');
}

/**
 * Split a relative path under the shared `assets/` root. Optional leading
 * `assets/` is accepted; `.` / `..`, backslash traversal and unsafe segments fail.
 * @param {string} input
 * @returns {string[] | null}
 */
export function parseAssetRelPath(input) {
  if (typeof input !== 'string') return null;
  let value = input.trim().replace(/\\/g, '/').replace(/^\/+/, '');
  if (value.startsWith('assets/')) value = value.slice('assets/'.length);
  value = value.replace(/\/+$/, '');
  if (!value) return null;
  const segments = value.split('/');
  if (segments.length === 0 || segments.length > ASSET_DEPTH_MAX) return null;
  if (segments.some((segment) => !isAssetName(segment))) return null;
  return segments;
}

/** @param {string} relPath */
export function assetParent(relPath) {
  const slash = relPath.lastIndexOf('/');
  return slash === -1 ? '' : relPath.slice(0, slash);
}

/** @param {string} relPath */
export function assetBaseName(relPath) {
  return relPath.slice(relPath.lastIndexOf('/') + 1);
}

/** @param {unknown} value */
export function isDateString(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** @param {Date} [date] */
export function todayString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** @param {string} value */
function splitExt(value) {
  const base = String(value || '').split(/[\\/]/).pop() || '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return { stem: base, ext: '' };
  return { stem: base.slice(0, dot), ext: base.slice(dot + 1).toLowerCase() };
}

/** @param {string} input @param {string} fallback @param {number} maxLen @param {string} joiner */
function sanitizeToken(input, fallback, maxLen, joiner = '_') {
  let s = String(input ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, joiner)
    .replace(new RegExp(`\\${joiner}{2,}`, 'g'), joiner)
    .replace(new RegExp(`^[^A-Za-z0-9]+`), '')
    .replace(new RegExp(`[\\${joiner}]+$`), '');
  if (!s) s = fallback;
  return s.slice(0, maxLen);
}

/**
 * Turn any browser filename into an URL-safe asset filename.
 * @param {string} original
 */
export function sanitizeAssetName(original) {
  const { stem, ext } = splitExt(original);
  const safeStem = sanitizeToken(stem, 'file', 60, '_').replace(/\.+/g, '_');
  const safeExt = ext.replace(/[^a-z0-9]/g, '').slice(0, 10);
  return safeExt ? `${safeStem}.${safeExt}` : safeStem;
}

/**
 * Turn any browser filename into a valid code tab filename.
 * @param {string} original
 */
export function sanitizeCodeFileName(original) {
  let { stem } = splitExt(original);
  if (!stem && /\.js$/i.test(String(original || '').trim())) stem = 'file';
  const safeStem = sanitizeToken(stem, 'file', 50, '_').replace(/\.+/g, '_');
  return `${safeStem}.js`;
}

/**
 * Turn any browser filename into a valid library filename.
 * @param {string} original
 */
export function sanitizeLibFileName(original) {
  const base = String(original || '').split(/[\\/]/).pop() || '';
  const withoutJs = base.replace(/\.js$/i, '').toLowerCase();
  let safe = withoutJs
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[^A-Za-z0-9]+/, '')
    .replace(/[._-]+$/, '');
  if (!safe) safe = 'lib';
  return `${safe.slice(0, 60)}.js`;
}

/** @param {string} name */
export function isJsFileName(name) {
  return /\.js$/i.test(String(name || ''));
}

/** @param {string} value */
export function isHttpUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

/** @param {string} name @param {Set<string>} [existingNames] */
export function sanitizeLibraryId(name, existingNames = new Set()) {
  let base = String(name || '')
    .toLowerCase()
    .replace(/\.js$/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!base) base = 'lib';
  base = base.slice(0, 32).replace(/-+$/g, '') || 'lib';
  let id = base;
  let n = 2;
  while (existingNames.has(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  return id;
}

/** @param {string} text */
export function slugify(text) {
  const slug = String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32)
    .replace(/-+$/g, '');
  return slug || 'sketch';
}

/**
 * @param {string} title
 * @param {Set<string>} existingIds
 * @param {Date} [date]
 */
export function makeSketchId(title, existingIds, date = new Date()) {
  const base = `${todayString(date)}-${slugify(title)}`;
  let id = base;
  let n = 2;
  while (existingIds.has(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  return id;
}

/**
 * @typedef {object} SketchMeta
 * @property {string} id
 * @property {string} title
 * @property {string} createdAt
 * @property {string[]} tags
 * @property {string} license
 * @property {boolean} public
 * @property {boolean} showCode
 * @property {string[]} libraries
 * @property {string[]} files
 */

/**
 * Coerce untrusted input into a valid SketchMeta.
 * @param {Record<string, any>} raw
 * @param {{ id: string, existing?: SketchMeta | null, files?: string[], date?: Date }} options
 * @returns {SketchMeta}
 */
export function normalizeMeta(raw, { id, existing = null, files, date = new Date() }) {
  const input = raw && typeof raw === 'object' ? raw : {};
  const fallback = existing || null;

  let title = typeof input.title === 'string' ? input.title.trim().slice(0, 80) : '';
  if (!title) title = fallback?.title || 'untitled';

  const createdAt = isDateString(input.createdAt)
    ? input.createdAt
    : fallback?.createdAt && isDateString(fallback.createdAt)
      ? fallback.createdAt
      : todayString(date);

  let rawTags = Array.isArray(input.tags)
    ? input.tags
    : typeof input.tags === 'string'
      ? input.tags.split(',')
      : fallback?.tags || [];
  const tags = [];
  const seenTags = new Set();
  for (const rawTag of rawTags) {
    if (typeof rawTag !== 'string') continue;
    const tag = rawTag.trim().replace(/^#+/, '').slice(0, 24).trim();
    const key = tag.toLowerCase();
    if (!tag || seenTags.has(key)) continue;
    seenTags.add(key);
    tags.push(tag);
    if (tags.length >= 12) break;
  }

  const license = getLicense(input.license)?.id || fallback?.license || DEFAULT_LICENSE;

  const flag = (value, fallbackValue) => (typeof value === 'boolean' ? value : Boolean(fallbackValue));
  const isPublic = flag(input.public, fallback?.public ?? false);
  const showCode = flag(input.showCode, fallback?.showCode ?? true);

  const rawLibraries = Array.isArray(input.libraries) ? input.libraries : fallback?.libraries || [];
  /** @type {string[]} */
  const libraries = [];
  for (const libId of rawLibraries) {
    if (isLibId(libId) && !libraries.includes(libId)) libraries.push(libId);
  }

  let sourceFiles = Array.isArray(files)
    ? files
    : Array.isArray(input.files)
      ? input.files
      : fallback?.files || ['sketch.js'];
  /** @type {string[]} */
  const normalizedFiles = [];
  for (const name of sourceFiles) {
    if (isCodeFileName(name) && !normalizedFiles.includes(name)) normalizedFiles.push(name);
  }
  if (normalizedFiles.length === 0) normalizedFiles.push('sketch.js');

  return {
    id,
    title,
    createdAt,
    tags,
    license,
    public: isPublic,
    showCode,
    libraries,
    files: normalizedFiles,
  };
}

/**
 * @typedef {object} LibraryEntry
 * @property {string} id
 * @property {string} name
 * @property {string} [src]   // "libs/<file>.js" for local files
 * @property {string} [url]   // http(s) URL for remote files
 * @property {string} [version]
 * @property {boolean} [retired] // hidden from LIB panel but kept for existing sketches
 * @property {boolean} builtin
 */

/** @param {string} src */
export function localLibFileName(src) {
  if (typeof src !== 'string' || !src.startsWith('libs/')) return null;
  const fileName = src.slice('libs/'.length);
  return isLibFileName(fileName) ? fileName : null;
}

/** @param {LibraryEntry} entry @returns {string} */
export function localLibraryFileName(entry) {
  if (entry && typeof entry.name === 'string' && isCodeFileName(entry.name)) return entry.name;
  const srcName = entry ? localLibFileName(entry.src) : null;
  if (srcName && isCodeFileName(srcName)) return srcName;
  return sanitizeCodeFileName((entry && (entry.name || entry.id)) || 'lib');
}

/** @param {LibraryEntry} entry @param {string} file @returns {boolean} */
export function localLibraryMatchesFile(entry, file) {
  if (typeof file !== 'string' || !file) return false;
  if (findLibraryByFileName([entry], file)) return true;
  return file.toLowerCase() === localLibraryFileName(entry).toLowerCase();
}

/**
 * Find a registered library by its local file basename or display name (case-insensitive).
 * @param {LibraryEntry[]} libraries
 * @param {string} fileName
 * @returns {LibraryEntry | null}
 */
export function findLibraryByFileName(libraries, fileName) {
  const target = typeof fileName === 'string' ? fileName.toLowerCase() : '';
  if (!target || !Array.isArray(libraries)) return null;
  for (const entry of libraries) {
    if (!entry || typeof entry !== 'object') continue;
    const srcName = localLibFileName(entry.src);
    if (srcName && srcName.toLowerCase() === target) return entry;
    if (typeof entry.name === 'string' && entry.name.toLowerCase() === target) return entry;
  }
  return null;
}

/**
 * @param {unknown} raw
 * @returns {{ libraries: LibraryEntry[] }}
 */
export function normalizeRegistry(raw) {
  const list = raw && Array.isArray(raw.libraries) ? raw.libraries : [];
  /** @type {LibraryEntry[]} */
  let libraries = [];
  const seen = new Set();
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const id = entry.id;
    if (!isLibId(id) || seen.has(id)) continue;
    let name = typeof entry.name === 'string' ? entry.name.trim().slice(0, 80) : '';
    if (typeof entry.url === 'string') {
      if (!isHttpUrl(entry.url) || id === 'p5') continue;
      if (!name) name = libraryNameFromUrl(entry.url);
      seen.add(id);
      /** @type {LibraryEntry} */
      const normalizedRemote = { id, name, url: entry.url.trim(), builtin: false };
      if (isLibVersion(entry.version)) normalizedRemote.version = entry.version;
      if (entry.retired === true) normalizedRemote.retired = true;
      libraries.push(normalizedRemote);
      continue;
    }
    const fileName = localLibFileName(entry.src);
    if (!fileName) continue;
    if (!name) name = fileName;
    seen.add(id);
    /** @type {LibraryEntry} */
    const normalized = { id, name, src: `libs/${fileName}`, builtin: id === 'p5' };
    if (isLibVersion(entry.version)) normalized.version = entry.version;
    if (entry.retired === true) normalized.retired = true;
    libraries.push(normalized);
  }

  // p5 core is always the first, always-on library.
  const p5Index = libraries.findIndex((entry) => entry.id === 'p5');
  if (p5Index === -1) {
    libraries.unshift({ id: 'p5', name: 'p5.js', src: 'libs/p5.min.js', version: '1.11.13', builtin: true });
  } else {
    const [p5] = libraries.splice(p5Index, 1);
    p5.builtin = true;
    if (p5.url || !p5.src) {
      // p5 core must stay local so the runtime never depends on a CDN.
      delete p5.url;
      p5.src = 'libs/p5.min.js';
    }
    libraries.unshift(p5);
  }
  return { libraries };
}

/** @param {string} value */
export function libraryNameFromUrl(value) {
  try {
    const url = new URL(value);
    const last = decodeURIComponent(url.pathname.split('/').filter(Boolean).pop() || '');
    return (last || url.hostname || 'library').slice(0, 80);
  } catch {
    return 'library';
  }
}

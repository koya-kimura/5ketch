import { localLibraryMatchesFile, normalizeLibVersion } from './validate.mjs';

/**
 * @typedef {import('./validate.mjs').LibraryEntry} LibraryEntry
 * @typedef {import('./validate.mjs').SketchMeta} SketchMeta
 * @typedef {{ id: string, name: string, src: string, version?: string, builtin?: boolean }} RuntimeLibrary
 */

/** @param {unknown} value */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** @param {LibraryEntry} entry */
function runtimeSrc(entry) {
  if (entry.url) return entry.url;
  if (entry.src) {
    const fileName = entry.src.replace(/^libs\//, '');
    // Runtime pages set <base href="../../">, so scripts are root-relative within the site.
    return `libs/${fileName}`;
  }
  return null;
}

/**
 * Resolve which scripts the runtime page must load, in order:
 * built-in p5 first, then enabled registered libraries in registry order.
 * Local libraries overridden by a sketch code file (same file/display name)
 * are skipped because that sketch file is loaded with the tabs instead.
 * @param {{ libraries: LibraryEntry[] }} registry
 * @param {string[]} enabledIds
 * @param {string[]} [files]
 * @returns {RuntimeLibrary[]}
 */
export function runtimeLibs(registry, enabledIds = [], files = []) {
  const enabled = new Set(enabledIds);
  const out = [];
  for (const pass of [true, false]) {
    for (const entry of registry.libraries || []) {
      const isBuiltin = Boolean(entry.builtin);
      if (isBuiltin !== pass) continue;
      if (!isBuiltin && !enabled.has(entry.id)) continue;
      const isLocal = typeof entry.src === 'string' && entry.src.startsWith('libs/');
      if (!isBuiltin && isLocal && files.some((file) => localLibraryMatchesFile(entry, file))) continue;
      const src = runtimeSrc(entry);
      if (!src) continue;
      /** @type {RuntimeLibrary} */
      const lib = { id: entry.id, name: entry.name, src, builtin: Boolean(entry.builtin) };
      if (entry.version) lib.version = entry.version;
      out.push(lib);
    }
  }
  return out;
}

/**
 * Script plan for one sketch:
 * - enabled local libraries overridden by a sketch code file load from that file in the library slot
 * - overridden local files are removed from the trailing sketch file list
 * @param {{ libraries: LibraryEntry[] }} registry
 * @param {SketchMeta} meta
 * @returns {{ libraries: RuntimeLibrary[], files: string[] }}
 */
export function runtimeScriptPlan(registry, meta) {
  const enabled = new Set(meta.libraries || []);
  const overrides = new Map();
  for (const entry of registry.libraries || []) {
    if (entry.builtin || !enabled.has(entry.id)) continue;
    if (typeof entry.src !== 'string' || !entry.src.startsWith('libs/')) continue;
    const file = (meta.files || []).find((item) => localLibraryMatchesFile(entry, item));
    if (file) overrides.set(entry.id, file);
  }
  const libraries = runtimeLibs(registry, meta.libraries, []).map((lib) => {
    const file = overrides.get(lib.id);
    return file ? { ...lib, src: `sketches/${meta.id}/${file}` } : lib;
  });
  const overrideSet = new Set([...overrides.values()].map((file) => file.toLowerCase()));
  const files = (meta.files || []).filter((file) => !overrideSet.has(file.toLowerCase()));
  return { libraries, files };
}

/**
 * Local library sources exposed to the read-only viewer code panel.
 * Built-in p5 and remote URL libraries are excluded.
 * @param {RuntimeLibrary[]} libraries
 */
export function localLibrarySources(libraries) {
  return libraries
    .filter((lib) => !lib.builtin && typeof lib.src === 'string' && /^libs\/[A-Za-z0-9][A-Za-z0-9._-]*\.js$/.test(lib.src))
    .map((lib) => ({ name: lib.name, src: lib.src, version: normalizeLibVersion(lib.version) }));
}

/** Dev-only in-frame bridge: snapshot the currently drawn canvas as a 600x600 WebP data URL. */
const THUMBNAIL_BRIDGE = `<script>
(function () {
  var pending = 0;
  function snapshot() {
    var canvases = document.querySelectorAll('canvas');
    var source = null;
    for (var i = 0; i < canvases.length; i += 1) {
      if (canvases[i].width > 0 && canvases[i].height > 0) { source = canvases[i]; break; }
    }
    if (!source) return null;
    var side = Math.min(source.width, source.height);
    if (!(side > 0)) return null;
    var out = document.createElement('canvas');
    out.width = 600;
    out.height = 600;
    var ctx = out.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, out.width, out.height);
    var sx = (source.width - side) / 2;
    var sy = (source.height - side) / 2;
    ctx.drawImage(source, sx, sy, side, side, 0, 0, out.width, out.height);
    var url = out.toDataURL('image/webp', 0.8);
    return typeof url === 'string' && url.indexOf('data:image/webp') === 0 ? url : null;
  }
  function flush() {
    if (!pending) return;
    var id = pending;
    pending = 0;
    var dataUrl = null;
    try { dataUrl = snapshot(); } catch (error) { dataUrl = null; }
    window.parent.postMessage({
      type: '5ketch:thumbnail',
      id: id,
      ok: Boolean(dataUrl),
      dataUrl: dataUrl
    }, '*');
  }
  try {
    if (window.p5 && window.p5.prototype && typeof window.p5.prototype.registerMethod === 'function') {
      window.p5.prototype.registerMethod('post', flush);
    }
  } catch (error) {}
  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.type !== '5ketch:capture-thumbnail') return;
    pending = typeof data.id === 'number' ? data.id : Date.now();
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () { if (pending) flush(); });
    });
    window.setTimeout(function () { if (pending) flush(); }, 90);
  });
  window.addEventListener('keydown', function (event) {
    if ((event.metaKey || event.ctrlKey) && event.altKey && !event.shiftKey && event.code === 'KeyT') {
      event.preventDefault();
      window.parent.postMessage({ type: '5ketch:capture-shortcut' }, '*');
    }
  });
})();
</script>`;

/** Dev-only console bridge: forwards iframe console output/errors to the local studio. */
const CONSOLE_BRIDGE = `<script>
(function () {
  var MAX_TEXT = 4000;
  function safeString(value) {
    if (typeof value === 'string') return value;
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return String(value);
    if (typeof value === 'symbol') return value.toString();
    if (typeof value === 'function') return '[Function' + (value.name ? ': ' + value.name : '') + ']';
    if (value instanceof Error) return value.name + ': ' + value.message;
    if (typeof Element !== 'undefined' && value instanceof Element) {
      var id = value.id ? '#' + value.id : '';
      var cls = typeof value.className === 'string' && value.className.trim()
        ? '.' + value.className.trim().split(/\\s+/).join('.')
        : '';
      return '<' + String(value.tagName).toLowerCase() + id + cls + '>';
    }
    try {
      var seen = [];
      var out = JSON.stringify(value, function (key, val) {
        if (typeof val === 'object' && val !== null) {
          if (seen.indexOf(val) !== -1) return '[Circular]';
          seen.push(val);
          if (seen.length > 80) return '[MaxDepth]';
        }
        if (typeof val === 'function') return '[Function]';
        if (typeof val === 'bigint') return val.toString() + 'n';
        return val;
      });
      return out === undefined ? String(value) : out;
    } catch (error) {
      try { return String(value); } catch (inner) { return '[Unprintable]'; }
    }
  }
  function format(args) {
    var parts = [];
    for (var i = 0; i < args.length; i += 1) parts.push(safeString(args[i]));
    var text = parts.join(' ');
    if (text.length > MAX_TEXT) text = text.slice(0, MAX_TEXT) + '...';
    return text;
  }
  function send(level, args) {
    var text = '';
    try { text = format(args); } catch (error) { text = '[Unprintable]'; }
    try { window.parent.postMessage({ type: '5ketch:console', level: level, text: text }, '*'); } catch (error) {}
  }
  var methods = ['log', 'info', 'warn', 'error', 'debug'];
  for (var i = 0; i < methods.length; i += 1) {
    (function (level) {
      var original = console[level];
      console[level] = function () {
        send(level, arguments);
        if (typeof original === 'function') return original.apply(console, arguments);
      };
    })(methods[i]);
  }
  if (typeof console.clear === 'function') {
    var originalClear = console.clear;
    console.clear = function () {
      try { window.parent.postMessage({ type: '5ketch:console', level: 'clear', text: '' }, '*'); } catch (error) {}
      return originalClear.apply(console, arguments);
    };
  }
  window.addEventListener('error', function (event) {
    var target = event && event.target;
    if (target && target !== window && target.tagName) {
      send('error', ['Failed to load ' + String(target.tagName).toLowerCase() + ': ' + (target.src || target.href || '')]);
      return;
    }
    var message = event && event.message ? event.message : 'Script error';
    var file = event && event.filename ? String(event.filename).split('/').pop() : '';
    var where = file ? ' (' + file + ':' + (event.lineno || 0) + ')' : '';
    send('error', [message + where]);
  }, true);
  window.addEventListener('unhandledrejection', function (event) {
    var reason = event && event.reason !== undefined ? event.reason : 'Unhandled rejection';
    send('error', ['Unhandled rejection:', reason]);
  });
})();
</script>`;

/**
 * Classic-script runtime: p5 -> enabled libraries -> sketch tabs (in tab order).
 * `base href="../../"` makes the site root the base URL, so sketch code can use
 * shared asset paths like `assets/images/foo.png` in dev and on GitHub Pages.
 * @param {{ id: string, title?: string, libraries: RuntimeLibrary[], files: string[], thumbnailBridge?: boolean, consoleBridge?: boolean }} options
 */
export function renderRuntimeHtml({ id, title, libraries, files, thumbnailBridge = false, consoleBridge = false }) {
  // CORS-enabled scripts let the dev console bridge see real uncaught error messages
  // (sandboxed iframes otherwise report opaque-origin scripts as "Script error.").
  const cors = consoleBridge ? ' crossorigin="anonymous"' : '';
  const libTags = libraries
    .map((lib) => {
      const attr = /^https?:\/\//.test(lib.src) ? '' : cors;
      return `  <script src="${escapeHtml(lib.src)}"${attr}></script>`;
    })
    .join('\n');
  const fileTags = files
    .map((file) => `  <script src="sketches/${escapeHtml(id)}/${escapeHtml(file)}"${cors}></script>`)
    .join('\n');
  const bridgeTag = thumbnailBridge ? `\n${THUMBNAIL_BRIDGE}` : '';
  const consoleTag = consoleBridge ? `\n${CONSOLE_BRIDGE}` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<base href="../../">
<title>${escapeHtml(title || 'sketch')}</title>${consoleTag}
<style>
html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; background: #000; }
canvas { display: block; }
</style>
</head>
<body>
${libTags}${bridgeTag}
${fileTags}
</body>
</html>
`;
}

/**
 * @param {SketchMeta} meta
 * @param {{ previewUrl: string, thumbUrl?: string | null, localLibraries?: Array<{ name: string, src: string, version: string }> }} options
 */
export function manifestEntry(meta, { previewUrl, thumbUrl = null, localLibraries = [] }) {
  return {
    id: meta.id,
    title: meta.title,
    createdAt: meta.createdAt,
    tags: [...meta.tags],
    license: meta.license,
    public: meta.public,
    showCode: meta.showCode,
    libraries: [...meta.libraries],
    files: [...meta.files],
    localLibraries,
    previewUrl,
    thumbUrl,
  };
}

/**
 * Newest first, then id.
 * @param {{ createdAt: string, id: string }} a
 * @param {{ createdAt: string, id: string }} b
 */
export function sortManifest(a, b) {
  return b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id);
}

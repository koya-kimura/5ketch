/**
 * @typedef {import('./validate.mjs').LibraryEntry} LibraryEntry
 * @typedef {import('./validate.mjs').SketchMeta} SketchMeta
 * @typedef {{ id: string, name: string, src: string }} RuntimeLibrary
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
 * @param {{ libraries: LibraryEntry[] }} registry
 * @param {string[]} enabledIds
 * @returns {RuntimeLibrary[]}
 */
export function runtimeLibs(registry, enabledIds = []) {
  const enabled = new Set(enabledIds);
  const out = [];
  for (const pass of [true, false]) {
    for (const entry of registry.libraries || []) {
      const isBuiltin = Boolean(entry.builtin);
      if (isBuiltin !== pass) continue;
      if (!isBuiltin && !enabled.has(entry.id)) continue;
      const src = runtimeSrc(entry);
      if (!src) continue;
      out.push({ id: entry.id, name: entry.name, src });
    }
  }
  return out;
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

/**
 * Classic-script runtime: p5 -> enabled libraries -> sketch tabs (in tab order).
 * `base href="../../"` makes the site root the base URL, so sketch code can use
 * shared asset paths like `assets/images/foo.png` in dev and on GitHub Pages.
 * @param {{ id: string, title?: string, libraries: RuntimeLibrary[], files: string[], thumbnailBridge?: boolean }} options
 */
export function renderRuntimeHtml({ id, title, libraries, files, thumbnailBridge = false }) {
  const libTags = libraries
    .map((lib) => `  <script src="${escapeHtml(lib.src)}"></script>`)
    .join('\n');
  const fileTags = files
    .map((file) => `  <script src="sketches/${escapeHtml(id)}/${escapeHtml(file)}"></script>`)
    .join('\n');
  const bridgeTag = thumbnailBridge ? `\n${THUMBNAIL_BRIDGE}` : '';
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<base href="../../">
<title>${escapeHtml(title || 'sketch')}</title>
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
 * @param {{ previewUrl: string, thumbUrl?: string | null }} options
 */
export function manifestEntry(meta, { previewUrl, thumbUrl = null }) {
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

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
    // Runtime pages live at sketches/<id>/ so shared libraries are two levels up.
    return `../../libs/${fileName}`;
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

/**
 * Classic-script runtime: p5 -> enabled libraries -> sketch tabs (in tab order).
 * @param {{ title?: string, libraries: RuntimeLibrary[], files: string[] }} options
 */
export function renderRuntimeHtml({ title, libraries, files }) {
  const libTags = libraries
    .map((lib) => `  <script src="${escapeHtml(lib.src)}"></script>`)
    .join('\n');
  const fileTags = files
    .map((file) => `  <script src="./${escapeHtml(file)}"></script>`)
    .join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title || 'sketch')}</title>
<style>
html, body { margin: 0; padding: 0; height: 100%; overflow: hidden; background: #000; }
canvas { display: block; }
</style>
</head>
<body>
${libTags}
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

import fs from 'node:fs';
import path from 'node:path';
import {
  LIMITS,
  StoreError,
  addLibraryFromSketch,
  addLocalLibrary,
  addRemoteLibrary,
  assetUsage,
  buildManifest,
  buildRuntimePreviewHtml,
  createAssetFolder,
  createSketch,
  createSketchFile,
  deleteAssetPath,
  deleteSketch,
  deleteSketchFile,
  getSketchDetail,
  listAssetLibrary,
  readRegistry,
  removeLibrary,
  renameAssetPath,
  renameSketchFile,
  resolveInside,
  saveSketchFile,
  saveSketchMeta,
  saveSketchThumbnail,
  setLibraryVersion,
  uploadAsset,
} from './store.mjs';
import {
  ASSET_DEPTH_MAX,
  isAllowedAssetName,
  isAssetDirName,
  isCodeFileName,
  isLibFileName,
  isSketchId,
} from '../shared/validate.mjs';

const API_HEADER = 'x-5ketch-local';

const MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.frag': 'text/plain; charset=utf-8',
  '.vert': 'text/plain; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};

/** @param {string | undefined} hostHeader */
export function isLoopbackHost(hostHeader) {
  if (typeof hostHeader !== 'string' || !hostHeader) return false;
  let host;
  if (hostHeader.startsWith('[')) {
    const end = hostHeader.indexOf(']');
    host = end === -1 ? hostHeader : hostHeader.slice(0, end + 1);
  } else {
    host = hostHeader.split(':')[0];
  }
  const lower = host.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]' || lower === '::1';
}

/** @param {string | undefined} address */
export function isLoopbackAddress(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

/** @param {string | undefined} origin */
export function isAllowedOrigin(origin) {
  if (!origin) return true;
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && isLoopbackHost(url.host);
  } catch {
    return false;
  }
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 */
function sendJson(res, status, body) {
  const data = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(data);
}

/** @param {import('node:http').ServerResponse} res @param {unknown} error */
function sendError(res, error) {
  if (error instanceof StoreError) {
    sendJson(res, error.status, { error: error.code, message: error.message });
    return;
  }
  console.error('[5ketch api]', error);
  sendJson(res, 500, { error: 'INTERNAL', message: 'Internal server error' });
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {number} limit
 * @returns {Promise<Buffer>}
 */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    /** @type {Buffer[]} */
    const chunks = [];
    let size = 0;
    let settled = false;
    req.on('data', (chunk) => {
      if (settled) return;
      size += chunk.length;
      if (size > limit) {
        settled = true;
        reject(new StoreError(413, 'TOO_LARGE', 'Request body is too large'));
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks));
    });
    req.on('error', (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    });
  });
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {number} limit
 */
async function readJson(req, limit = 256 * 1024) {
  const type = String(req.headers['content-type'] || '').toLowerCase();
  if (!type.includes('application/json')) {
    throw new StoreError(415, 'BAD_CONTENT_TYPE', 'Expected application/json');
  }
  const buffer = await readBody(req, limit);
  if (buffer.length === 0) return {};
  try {
    return JSON.parse(buffer.toString('utf8'));
  } catch {
    throw new StoreError(400, 'BAD_JSON', 'Invalid JSON body');
  }
}

/** @param {string} value */
function decodeHeader(value) {
  try {
    return decodeURIComponent(String(value || ''));
  } catch {
    throw new StoreError(400, 'BAD_HEADER', 'Invalid header encoding');
  }
}

/** @param {string} value */
function decodeSegment(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new StoreError(400, 'BAD_PATH', 'Invalid URL encoding');
  }
}

/**
 * Serve a file under root with CORS enabled (needed by sandboxed preview iframes).
 * @param {string} root
 * @param {import('node:http').ServerResponse} res
 * @param {string[]} segments
 * @param {boolean} headOnly
 */
function sendStaticFile(root, res, segments, headOnly) {
  let file;
  try {
    file = resolveInside(root, ...segments);
    const stat = fs.lstatSync(file);
    if (!stat.isFile()) throw new StoreError(404, 'NOT_FOUND', 'Not found');
    const data = fs.readFileSync(file);
    const ext = path.extname(file).toLowerCase();
    res.statusCode = 200;
    res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream');
    res.setHeader('Content-Length', String(data.length));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(headOnly ? undefined : data);
  } catch (error) {
    if (error instanceof StoreError) {
      res.statusCode = error.status === 400 ? 400 : 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end('Not found');
      return;
    }
    if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'ENOENT') {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Not found');
      return;
    }
    throw error;
  }
}

/**
 * Local-only API + preview/static middleware. Only mounted by Vite dev server.
 * @param {string} root
 */
export function createLocalMiddleware(root) {
  return async function localMiddleware(req, res, next) {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      next();
      return;
    }
    const pathname = url.pathname;
    const isOurPath =
      pathname === '/api' ||
      pathname.startsWith('/api/') ||
      pathname === '/sketches' ||
      pathname.startsWith('/sketches/') ||
      pathname === '/libs' ||
      pathname.startsWith('/libs/') ||
      pathname === '/assets' ||
      pathname.startsWith('/assets/') ||
      pathname === '/data/sketches.json';

    if (!isOurPath) {
      next();
      return;
    }

    // Everything below is only reachable from the loopback interface.
    if (!isLoopbackHost(req.headers.host) || !isLoopbackAddress(req.socket.remoteAddress)) {
      res.statusCode = 403;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Localhost only');
      return;
    }

    const method = req.method || 'GET';

    try {
      // ---- Dev-only local API -------------------------------------------
      if (pathname === '/api' || pathname.startsWith('/api/')) {
        if (req.headers[API_HEADER] !== '1') {
          throw new StoreError(403, 'FORBIDDEN', 'Missing local client header');
        }
        if (!isAllowedOrigin(req.headers.origin)) {
          throw new StoreError(403, 'FORBIDDEN', 'Origin is not localhost');
        }
        const fetchSite = req.headers['sec-fetch-site'];
        if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
          throw new StoreError(403, 'FORBIDDEN', 'Cross-site request rejected');
        }
        const segments = pathname
          .split('/')
          .filter(Boolean)
          .map(decodeSegment); // ['api', ...]
        const route = segments.slice(1);

        // /api/sketches
        if (route.length === 1 && route[0] === 'sketches') {
          if (method === 'POST') {
            const body = await readJson(req);
            const detail = createSketch(root, { title: typeof body.title === 'string' ? body.title : '' });
            sendJson(res, 201, detail);
            return;
          }
        }

        // /api/libs
        if (route[0] === 'libs') {
          if (route.length === 1 && route[0] === 'libs') {
            if (method === 'GET') {
              sendJson(res, 200, readRegistry(root));
              return;
            }
            if (method === 'POST') {
              const originalName = decodeHeader(req.headers['x-filename']);
              const bump = req.headers['x-bump'] ? decodeHeader(req.headers['x-bump']) : 'patch';
              const buffer = await readBody(req, LIMITS.libBytes);
              const result = addLocalLibrary(root, originalName, buffer, bump);
              sendJson(res, result.updated ? 200 : 201, result);
              return;
            }
          }
          if (route.length === 2 && route[1] === 'remote' && method === 'POST') {
            const body = await readJson(req);
            const result = addRemoteLibrary(root, body.url, typeof body.name === 'string' ? body.name : '');
            sendJson(res, 201, result);
            return;
          }
          if (route.length === 2 && route[1] === 'from-sketch' && method === 'POST') {
            const body = await readJson(req);
            const result = addLibraryFromSketch(
              root,
              typeof body.sketchId === 'string' ? body.sketchId : '',
              typeof body.file === 'string' ? body.file : '',
              body.bump === undefined ? 'patch' : body.bump,
            );
            sendJson(res, result.updated ? 200 : 201, result);
            return;
          }
          if (route.length === 3 && route[0] === 'libs' && route[2] === 'version' && method === 'PUT') {
            const body = await readJson(req);
            const result = setLibraryVersion(root, route[1], body.version);
            sendJson(res, 200, result);
            return;
          }
          if (route.length === 2 && method === 'DELETE') {
            const result = removeLibrary(root, route[1]);
            sendJson(res, 200, result);
            return;
          }
        }

        // /api/assets — shared asset library (folders + files across all sketches)
        if (route[0] === 'assets') {
          if (route.length === 1) {
            if (method === 'GET') {
              sendJson(res, 200, listAssetLibrary(root));
              return;
            }
            if (method === 'POST') {
              const folder = decodeHeader(req.headers['x-folder']);
              const originalName = decodeHeader(req.headers['x-filename']);
              const buffer = await readBody(req, LIMITS.assetBytes);
              const asset = uploadAsset(root, folder, originalName, buffer);
              sendJson(res, 201, asset);
              return;
            }
            if (method === 'DELETE') {
              const result = deleteAssetPath(root, url.searchParams.get('path') || '');
              sendJson(res, 200, { ok: true, ...result });
              return;
            }
          }
          if (route.length === 2 && route[1] === 'folders' && method === 'POST') {
            const body = await readJson(req);
            const folder = createAssetFolder(root, body.path);
            sendJson(res, 201, folder);
            return;
          }
          if (route.length === 2 && route[1] === 'rename' && method === 'POST') {
            const body = await readJson(req);
            const result = renameAssetPath(root, body.from, body.to);
            sendJson(res, 200, result);
            return;
          }
          if (route.length === 2 && route[1] === 'usage' && method === 'GET') {
            const usage = assetUsage(root, url.searchParams.get('path') || '');
            sendJson(res, 200, usage);
            return;
          }
          throw new StoreError(404, 'NOT_FOUND', 'Unknown assets API route');
        }

        // /api/sketches/:id ...
        if (route[0] === 'sketches' && route.length >= 2) {
          const id = route[1];
          if (!isSketchId(id)) throw new StoreError(400, 'BAD_SKETCH_ID', 'Invalid sketch id');

          if (route.length === 2) {
            if (method === 'GET') {
              sendJson(res, 200, getSketchDetail(root, id));
              return;
            }
            if (method === 'DELETE') {
              deleteSketch(root, id);
              sendJson(res, 200, { ok: true });
              return;
            }
          }

          if (route.length === 3 && route[2] === 'meta' && method === 'PUT') {
            const body = await readJson(req);
            const meta = saveSketchMeta(root, id, body);
            sendJson(res, 200, { meta });
            return;
          }

          if (route.length === 3 && route[2] === 'thumbnail' && method === 'POST') {
            const type = String(req.headers['content-type'] || '').toLowerCase();
            if (!type.startsWith('image/webp')) {
              throw new StoreError(415, 'BAD_CONTENT_TYPE', 'Expected image/webp');
            }
            const buffer = await readBody(req, LIMITS.thumbBytes);
            const saved = saveSketchThumbnail(root, id, buffer);
            sendJson(res, 200, { ok: true, path: saved.path, size: saved.size });
            return;
          }

          if (route.length === 3 && route[2] === 'files') {
            if (method === 'POST') {
              const body = await readJson(req);
              const result = createSketchFile(root, id, {
                name: typeof body.name === 'string' && body.name ? body.name : undefined,
                content: typeof body.content === 'string' ? body.content : undefined,
              });
              sendJson(res, 201, result);
              return;
            }
          }

          if (route.length === 4 && route[2] === 'files') {
            const name = route[3];
            if (!isCodeFileName(name)) throw new StoreError(400, 'BAD_FILE_NAME', 'Invalid code file name');
            if (method === 'PUT') {
              const buffer = await readBody(req, LIMITS.codeBytes);
              saveSketchFile(root, id, name, buffer.toString('utf8'));
              sendJson(res, 200, { ok: true });
              return;
            }
            if (method === 'DELETE') {
              const meta = deleteSketchFile(root, id, name);
              sendJson(res, 200, { meta });
              return;
            }
          }

          if (route.length === 5 && route[2] === 'files' && route[4] === 'rename' && method === 'POST') {
            const name = route[3];
            const body = await readJson(req);
            const meta = renameSketchFile(root, id, name, body.to);
            sendJson(res, 200, { meta });
            return;
          }

        }

        throw new StoreError(404, 'NOT_FOUND', 'Unknown API route');
      }

      // ---- Read-only routes (GET/HEAD only) -----------------------------
      if (method !== 'GET' && method !== 'HEAD') {
        res.statusCode = 405;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Method not allowed');
        return;
      }
      const headOnly = method === 'HEAD';

      if (pathname === '/data/sketches.json') {
        const manifest = buildManifest(root, { mode: 'dev' });
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.end(headOnly ? undefined : JSON.stringify(manifest));
        return;
      }

      const segments = pathname.split('/').filter(Boolean).map(decodeSegment);

      if (segments[0] === 'sketches') {
        if (segments.length === 3 && segments[2] === '__preview.html') {
          const id = segments[1];
          if (!isSketchId(id)) throw new StoreError(404, 'SKETCH_NOT_FOUND', 'Sketch not found');
          const html = buildRuntimePreviewHtml(root, id);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.end(headOnly ? undefined : html);
          return;
        }
        if (segments.length === 3 && isSketchId(segments[1]) && segments[2] === 'thumb.webp') {
          sendStaticFile(root, res, ['sketches', segments[1], 'thumb.webp'], headOnly);
          return;
        }
        if (segments.length === 3 && isSketchId(segments[1]) && isCodeFileName(segments[2])) {
          sendStaticFile(root, res, ['sketches', segments[1], segments[2]], headOnly);
          return;
        }
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Not found');
        return;
      }

      if (segments[0] === 'libs') {
        if (segments.length === 2 && isLibFileName(segments[1])) {
          sendStaticFile(root, res, ['libs', segments[1]], headOnly);
          return;
        }
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Not found');
        return;
      }

      if (segments[0] === 'assets') {
        const rest = segments.slice(1);
        const valid =
          rest.length > 0 &&
          rest.length <= ASSET_DEPTH_MAX &&
          rest.slice(0, -1).every((segment) => isAssetDirName(segment)) &&
          isAllowedAssetName(rest[rest.length - 1]);
        if (valid) {
          sendStaticFile(root, res, ['assets', ...rest], headOnly);
          return;
        }
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Not found');
        return;
      }

      res.statusCode = 404;
      res.end('Not found');
    } catch (error) {
      if (res.headersSent) {
        res.end();
        return;
      }
      // Preview iframe: show a minimal in-frame error instead of raw JSON.
      if (pathname.endsWith('__preview.html') && error instanceof StoreError && error.status !== 400 && error.status !== 403) {
        res.statusCode = error.status;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(
          `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000;color:#777;font:12px monospace"><pre style="padding:12px">${error.code}</pre>`,
        );
        return;
      }
      sendError(res, error);
    }
  };
}

/**
 * Vite plugin: local API + preview runtime exist only while `vite` (dev) runs.
 */
export function localServerPlugin() {
  /** @type {string} */
  let root = process.cwd();
  return {
    name: '5ketch-local-server',
    apply: 'serve',
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use(createLocalMiddleware(root));
    },
  };
}

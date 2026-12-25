/**
 * Capture square WebP gallery thumbnails for sketches.
 *
 *   npm run thumbnails                 # capture / refresh every sketch
 *   npm run thumbnails -- --missing    # only sketches without thumb.webp
 *   npm run thumbnails -- <id> [<id>]  # specific sketch ids
 *
 * Requires Playwright's Chromium once: `npx playwright install chromium`.
 * Output: sketches/<id>/thumb.webp (600×600, WebP). Private sketches' thumbs are
 * kept local and never copied to the public build.
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import {
  buildRuntimePreviewHtml,
  hasSketchThumbnail,
  listSketchIds,
  resolveInside,
  saveSketchThumbnail,
} from '../server/store.mjs';
import { isSketchId } from '../shared/validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIZE = 600;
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

const args = process.argv.slice(2);
const flags = new Set(args.filter((arg) => arg.startsWith('--')));
const explicitIds = args.filter((arg) => !arg.startsWith('--'));
const existing = new Set(listSketchIds(root));
let ids = explicitIds.length > 0 ? explicitIds : [...existing];
for (const id of ids) {
  if (!existing.has(id)) throw new Error(`Unknown sketch id: ${id}`);
}
if (flags.has('--missing')) ids = ids.filter((id) => !hasSketchThumbnail(root, id));
if (ids.length === 0) {
  console.log('[thumbnails] nothing to capture');
  process.exit(0);
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const parts = url.pathname.split('/').filter(Boolean).map((segment) => decodeURIComponent(segment));
    if (parts.length === 3 && parts[0] === 'sketches' && isSketchId(parts[1]) && parts[2] === '__preview.html') {
      const html = buildRuntimePreviewHtml(root, parts[1]);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }
    if (parts[0] === 'sketches' || parts[0] === 'libs') {
      const file = resolveInside(root, ...parts);
      const data = fs.readFileSync(file);
      const ext = path.extname(file).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Content-Length': String(data.length),
        'Cache-Control': 'no-store',
      });
      res.end(data);
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const address = server.address();
const base = `http://127.0.0.1:${address.port}`;
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: SIZE, height: SIZE },
  deviceScaleFactor: 1,
  locale: 'en-US',
});
const page = await context.newPage();
let failed = 0;
const started = Date.now();

try {
  for (let index = 0; index < ids.length; index += 1) {
    const id = ids[index];
    const label = `[${index + 1}/${ids.length}] ${id}`;
    try {
      await page.goto(`${base}/sketches/${encodeURIComponent(id)}/__preview.html`, {
        waitUntil: 'load',
        timeout: 15000,
      });
      await page.waitForSelector('canvas', { timeout: 6000 });
      // Let setup() run and a few animation frames settle before the still.
      await page.waitForTimeout(320);
      const image = await page.screenshot({ type: 'webp', quality: 78 });
      const saved = saveSketchThumbnail(root, id, image);
      console.log(`${label} → ${(saved.size / 1024).toFixed(1)} KB`);
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message.split('\n')[0] : String(error);
      console.error(`${label} FAILED: ${message}`);
    }
  }
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

const seconds = ((Date.now() - started) / 1000).toFixed(1);
if (failed > 0) {
  console.error(`[thumbnails] ${ids.length - failed} captured, ${failed} failed (${seconds}s)`);
  process.exitCode = 1;
} else {
  console.log(`[thumbnails] captured ${ids.length} thumbnail(s) in ${seconds}s`);
}

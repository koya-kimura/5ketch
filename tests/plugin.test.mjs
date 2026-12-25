import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { makeFixture } from './helpers.mjs';
import { createLocalMiddleware, isAllowedOrigin, isLoopbackAddress, isLoopbackHost } from '../server/local-plugin.mjs';
import { createSketch, saveSketchMeta, saveSketchThumbnail } from '../server/store.mjs';
import { todayString } from '../shared/validate.mjs';

test('loopback guards accept only local hosts, addresses and origins', () => {
  assert.equal(isLoopbackHost('localhost:5173'), true);
  assert.equal(isLoopbackHost('127.0.0.1:5173'), true);
  assert.equal(isLoopbackHost('[::1]:5173'), true);
  assert.equal(isLoopbackHost('localhost'), true);
  assert.equal(isLoopbackHost('localhost.evil.com'), false);
  assert.equal(isLoopbackHost('evil.com:5173'), false);
  assert.equal(isLoopbackHost('192.168.1.10:5173'), false);
  assert.equal(isLoopbackHost(undefined), false);

  assert.equal(isLoopbackAddress('127.0.0.1'), true);
  assert.equal(isLoopbackAddress('::1'), true);
  assert.equal(isLoopbackAddress('::ffff:127.0.0.1'), true);
  assert.equal(isLoopbackAddress('192.168.1.10'), false);
  assert.equal(isLoopbackAddress(undefined), false);

  assert.equal(isAllowedOrigin('http://localhost:5173'), true);
  assert.equal(isAllowedOrigin('http://127.0.0.1:5173'), true);
  assert.equal(isAllowedOrigin(undefined), true);
  assert.equal(isAllowedOrigin('null'), false);
  assert.equal(isAllowedOrigin('http://evil.com'), false);
  assert.equal(isAllowedOrigin('file://'), false);
});

test('local middleware: API needs local header, read-only routes behave, editor API works end to end', async () => {
  const fx = makeFixture();
  const sketch = createSketch(fx.root, { title: 'API Test', date: new Date(2026, 11, 24) });
  saveSketchMeta(fx.root, sketch.meta.id, { public: true, libraries: ['easing'] });
  saveSketchThumbnail(fx.root, sketch.meta.id, Buffer.from('RIFFxxxxWEBP'));
  const id = sketch.meta.id;

  const middleware = createLocalMiddleware(fx.root);
  const server = http.createServer((req, res) => {
    Promise.resolve(
      middleware(req, res, () => {
        res.statusCode = 418;
        res.end('next');
      }),
    ).catch((error) => {
      res.statusCode = 500;
      res.end(String(error));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const localHeaders = { 'x-5ketch-local': '1' };

  try {
    // Read-only dev routes
    const manifestRes = await fetch(`${base}/data/sketches.json`);
    assert.equal(manifestRes.status, 200);
    const manifest = await manifestRes.json();
    assert.equal(manifest.sketches[0].previewUrl, `sketches/${id}/__preview.html`);
    assert.equal(manifest.sketches[0].thumbUrl, `sketches/${id}/thumb.webp`);

    const previewRes = await fetch(`${base}/sketches/${id}/__preview.html`);
    assert.equal(previewRes.status, 200);
    const previewHtml = await previewRes.text();
    assert.match(previewHtml, /libs\/p5\.min\.js/);
    assert.ok(previewHtml.indexOf('p5.min.js') < previewHtml.indexOf('easing.js'));
    assert.ok(previewHtml.indexOf('easing.js') < previewHtml.indexOf('./sketch.js'));
    assert.match(previewHtml, /5ketch:capture-thumbnail/);

    const thumbRes = await fetch(`${base}/sketches/${id}/thumb.webp`);
    assert.equal(thumbRes.status, 200);
    assert.equal(thumbRes.headers.get('content-type'), 'image/webp');
    assert.equal(thumbRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(await thumbRes.text(), 'RIFFxxxxWEBP');

    // Capture the current frame as a thumbnail from the local viewer / editor.
    const newThumb = Buffer.from('RIFFyyyyWEBP');
    const saveThumbRes = await fetch(`${base}/api/sketches/${id}/thumbnail`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'image/webp' },
      body: newThumb,
    });
    assert.equal(saveThumbRes.status, 200);
    const savedThumb = await saveThumbRes.json();
    assert.equal(savedThumb.ok, true);
    assert.equal(savedThumb.size, newThumb.length);
    assert.equal(await (await fetch(`${base}/sketches/${id}/thumb.webp`)).text(), 'RIFFyyyyWEBP');
    assert.equal(
      (
        await fetch(`${base}/api/sketches/${id}/thumbnail`, {
          method: 'POST',
          headers: { ...localHeaders, 'content-type': 'text/plain' },
          body: newThumb,
        })
      ).status,
      415,
    );
    assert.equal(
      (
        await fetch(`${base}/api/sketches/${id}/thumbnail`, {
          method: 'POST',
          headers: { ...localHeaders, 'content-type': 'image/webp' },
          body: 'not-webp',
        })
      ).status,
      400,
    );

    const libRes = await fetch(`${base}/libs/easing.js`);
    assert.equal(libRes.status, 200);
    assert.equal(libRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(libRes.headers.get('cache-control'), 'no-store');
    assert.equal(libRes.headers.get('content-type'), 'text/javascript; charset=utf-8');

    // Sensitive / non-served files are blocked
    for (const blocked of [
      `/sketches/${id}/sketch.json`,
      `/libs/registry.json`,
      `/libs/p5.LICENSE.txt`,
      `/sketches/_template/sketch.js`,
      `/sketches/${id}`,
      `/libs`,
    ]) {
      const res = await fetch(`${base}${blocked}`);
      assert.ok([400, 404].includes(res.status), `${blocked} -> ${res.status}`);
    }
    // Raw request (fetch/URL normalizes dot segments before sending)
    const rawStatus = await new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port, path: `/sketches/${id}/assets/..%2f..%2fsketch.json`, method: 'GET' },
        (res) => {
          res.resume();
          res.on('end', () => resolve(res.statusCode));
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(rawStatus, 404);

    // API rejects requests without the local header / with foreign origin
    assert.equal((await fetch(`${base}/api/sketches/${id}`)).status, 403);
    assert.equal(
      (await fetch(`${base}/api/sketches/${id}`, { headers: { ...localHeaders, origin: 'http://evil.com' } })).status,
      403,
    );

    // API CRUD
    const detailRes = await fetch(`${base}/api/sketches/${id}`, { headers: localHeaders });
    assert.equal(detailRes.status, 200);
    const detail = await detailRes.json();
    assert.equal(detail.meta.public, true);
    assert.equal('pinned' in detail.meta, false);
    assert.equal(detail.files['sketch.js'], '// template\nfunction setup() {}\n');

    const createdRes = await fetch(`${base}/api/sketches`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'New API Sketch' }),
    });
    assert.equal(createdRes.status, 201);
    const created = await createdRes.json();
    assert.equal(created.meta.id, `${todayString()}-new-api-sketch`);
    assert.equal(created.meta.public, false);
    const newId = created.meta.id;

    // create / save / rename / delete tabs
    const addRes = await fetch(`${base}/api/sketches/${newId}/files`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'helper.js', content: 'class Helper {}\n' }),
    });
    assert.equal(addRes.status, 201);
    assert.deepEqual((await addRes.json()).meta.files, ['sketch.js', 'helper.js']);

    const saveRes = await fetch(`${base}/api/sketches/${newId}/files/helper.js`, {
      method: 'PUT',
      headers: { ...localHeaders, 'content-type': 'text/plain' },
      body: 'class Helper { v = 2; }\n',
    });
    assert.equal(saveRes.status, 200);

    const renameRes = await fetch(`${base}/api/sketches/${newId}/files/helper.js/rename`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ to: 'artist.js' }),
    });
    assert.equal(renameRes.status, 200);
    assert.deepEqual((await renameRes.json()).meta.files, ['sketch.js', 'artist.js']);

    assert.equal(
      (await fetch(`${base}/api/sketches/${newId}/files/sketch.js`, {
        method: 'DELETE',
        headers: localHeaders,
      })).status,
      200,
    );
    assert.equal(
      (await fetch(`${base}/api/sketches/${newId}/files/artist.js`, {
        method: 'DELETE',
        headers: localHeaders,
      })).status,
      409, // last file
    );

    // assets (raw body + encoded filename)
    const assetRes = await fetch(`${base}/api/sketches/${newId}/assets`, {
      method: 'POST',
      headers: {
        ...localHeaders,
        'content-type': 'application/octet-stream',
        'x-filename': encodeURIComponent('背景 画像.PNG'),
      },
      body: new Uint8Array([137, 80, 78, 71]),
    });
    assert.equal(assetRes.status, 201);
    assert.equal((await assetRes.json()).name, 'file.png');

    const assetRenameRes = await fetch(`${base}/api/sketches/${newId}/assets/file.png/rename`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ to: 'Cover Art.png' }),
    });
    assert.equal(assetRenameRes.status, 200);
    assert.deepEqual(await assetRenameRes.json(), {
      name: 'Cover_Art.png',
      path: 'assets/Cover_Art.png',
      size: 4,
    });
    assert.equal(fs.existsSync(path.join(fx.root, 'sketches', newId, 'assets', 'file.png')), false);
    assert.equal(fs.existsSync(path.join(fx.root, 'sketches', newId, 'assets', 'Cover_Art.png')), true);

    const assetRenameSame = await fetch(`${base}/api/sketches/${newId}/assets/Cover_Art.png/rename`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ to: 'Cover Art.png' }),
    });
    assert.equal(assetRenameSame.status, 200);

    const assetRenameUnsafe = await fetch(`${base}/api/sketches/${newId}/assets/Cover_Art.png/rename`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ to: 'script.js' }),
    });
    assert.equal(assetRenameUnsafe.status, 415);

    const assetRenameMissing = await fetch(`${base}/api/sketches/${newId}/assets/missing.png/rename`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ to: 'x.png' }),
    });
    assert.equal(assetRenameMissing.status, 404);

    // traversal via API is rejected
    const badSave = await fetch(`${base}/api/sketches/${newId}/files/..%2Fsketch.js`, {
      method: 'PUT',
      headers: { ...localHeaders, 'content-type': 'text/plain' },
      body: 'x',
    });
    assert.equal(badSave.status, 400);

    // add library from a sketch's saved .js file
    const fromSketch = await fetch(`${base}/api/libs/from-sketch`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ sketchId: newId, file: 'artist.js' }),
    });
    assert.equal(fromSketch.status, 201);
    const fromSketchBody = await fromSketch.json();
    assert.equal(fromSketchBody.entry.id, 'artist');
    assert.equal(fromSketchBody.entry.src, 'libs/artist.js');
    assert.equal(fromSketchBody.updated, false);
    assert.deepEqual(fromSketchBody.source, { sketchId: newId, file: 'artist.js' });
    assert.equal(fs.readFileSync(path.join(fx.root, 'libs', 'artist.js'), 'utf8'), 'class Helper { v = 2; }\n');

    const updateArtist = await fetch(`${base}/api/sketches/${newId}/files/artist.js`, {
      method: 'PUT',
      headers: { ...localHeaders, 'content-type': 'text/plain' },
      body: 'class Helper { v = 3; }\n',
    });
    assert.equal(updateArtist.status, 200);
    const fromSketchAgain = await fetch(`${base}/api/libs/from-sketch`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ sketchId: newId, file: 'artist.js' }),
    });
    assert.equal(fromSketchAgain.status, 200);
    const againBody = await fromSketchAgain.json();
    assert.equal(againBody.updated, true);
    assert.equal(fs.readFileSync(path.join(fx.root, 'libs', 'artist.js'), 'utf8'), 'class Helper { v = 3; }\n');

    const badFromSketch = await fetch(`${base}/api/libs/from-sketch`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ sketchId: '../evil', file: 'artist.js' }),
    });
    assert.equal(badFromSketch.status, 400);
    const missingFromSketch = await fetch(`${base}/api/libs/from-sketch`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ sketchId: newId, file: 'missing.js' }),
    });
    assert.equal(missingFromSketch.status, 404);

    // libraries API
    const libUpload = await fetch(`${base}/api/libs`, {
      method: 'POST',
      headers: {
        ...localHeaders,
        'content-type': 'application/octet-stream',
        'x-filename': encodeURIComponent('My Helper.js'),
      },
      body: 'class MyHelper {}\n',
    });
    assert.equal(libUpload.status, 201);
    const libResult = await libUpload.json();
    assert.equal(libResult.entry.id, 'my-helper');
    assert.equal(fs.existsSync(path.join(fx.root, 'libs', 'My_Helper.js')), true);

    const remoteLib = await fetch(`${base}/api/libs/remote`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/lib/util.js' }),
    });
    assert.equal(remoteLib.status, 201);

    const registryRes = await fetch(`${base}/api/libs`, { headers: localHeaders });
    const registry = await registryRes.json();
    assert.deepEqual(
      registry.libraries.map((l) => l.id),
      ['p5', 'p5-sound', 'easing', 'artist', 'my-helper', 'util'],
    );
    assert.equal(
      (await fetch(`${base}/api/libs/p5`, { method: 'DELETE', headers: localHeaders })).status,
      403,
    );

    const delSketch = await fetch(`${base}/api/sketches/${newId}`, {
      method: 'DELETE',
      headers: localHeaders,
    });
    assert.equal(delSketch.status, 200);
    assert.equal(
      (await fetch(`${base}/api/sketches/${newId}`, { headers: localHeaders })).status,
      404,
    );

    // unhandled routes fall through to Vite
    const nextRes = await fetch(`${base}/not-ours`);
    assert.equal(nextRes.status, 418);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fx.cleanup();
  }
});

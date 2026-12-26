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
    assert.deepEqual(manifest.sketches[0].localLibraries, [
      { name: 'easing.js', src: 'libs/easing.js', version: '0.1.0' },
    ]);

    const previewRes = await fetch(`${base}/sketches/${id}/__preview.html`);
    assert.equal(previewRes.status, 200);
    const previewHtml = await previewRes.text();
    assert.match(previewHtml, /<base href="\.\.\/\.\.\/">/);
    assert.match(previewHtml, /libs\/p5\.js/);
    assert.ok(previewHtml.indexOf('libs/p5.js') < previewHtml.indexOf('easing.js'));
    assert.ok(previewHtml.indexOf('easing.js') < previewHtml.indexOf(`sketches/${id}/sketch.js`));
    assert.match(previewHtml, /5ketch:capture-thumbnail/);
    assert.match(previewHtml, /5ketch:console/);
    assert.ok(previewHtml.indexOf('5ketch:console') < previewHtml.indexOf('libs/p5.js'));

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
      `/sketches/${id}/assets/file.png`,
      `/libs`,
      `/assets`,
      `/assets/sketch.json`,
    ]) {
      const res = await fetch(`${base}${blocked}`);
      assert.ok([400, 404].includes(res.status), `${blocked} -> ${res.status}`);
    }
    // Raw request (fetch/URL normalizes dot segments before sending)
    const rawStatus = await new Promise((resolve, reject) => {
      const req = http.request(
        { host: '127.0.0.1', port, path: '/assets/images/..%2f..%2fsketch.json', method: 'GET' },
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

    // shared assets API (folders + files shared across every sketch)
    const assetUploadRes = await fetch(`${base}/api/assets`, {
      method: 'POST',
      headers: {
        ...localHeaders,
        'content-type': 'application/octet-stream',
        'x-filename': encodeURIComponent('背景 画像.PNG'),
        'x-folder': encodeURIComponent('images'),
      },
      body: new Uint8Array([137, 80, 78, 71]),
    });
    assert.equal(assetUploadRes.status, 201);
    assert.deepEqual(await assetUploadRes.json(), { name: 'file.png', path: 'images/file.png', size: 4 });

    const folderRes = await fetch(`${base}/api/assets/folders`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ path: 'fonts/ui' }),
    });
    assert.equal(folderRes.status, 201);
    assert.deepEqual(await folderRes.json(), { path: 'fonts/ui' });

    const photoAdd = await fetch(`${base}/api/sketches/${newId}/files`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'photo.js',
        content: "// assets/images/file.png\nloadImage('assets/images/file.png');\n",
      }),
    });
    assert.equal(photoAdd.status, 201);

    const assetLibRes = await fetch(`${base}/api/assets`, { headers: localHeaders });
    assert.equal(assetLibRes.status, 200);
    assert.deepEqual(await assetLibRes.json(), {
      folders: ['fonts', 'fonts/ui', 'images'],
      assets: [{ name: 'file.png', path: 'images/file.png', size: 4 }],
    });

    const sharedAssetRes = await fetch(`${base}/assets/images/file.png`);
    assert.equal(sharedAssetRes.status, 200);
    assert.equal(sharedAssetRes.headers.get('access-control-allow-origin'), '*');
    assert.equal(sharedAssetRes.headers.get('content-type'), 'image/png');
    assert.deepEqual([...new Uint8Array(await sharedAssetRes.arrayBuffer())], [137, 80, 78, 71]);

    const usageRes = await fetch(`${base}/api/assets/usage?path=${encodeURIComponent('images/file.png')}`, {
      headers: localHeaders,
    });
    assert.equal(usageRes.status, 200);
    const usageBefore = await usageRes.json();
    assert.equal(usageBefore.total, 1);
    assert.equal(usageBefore.references, 2);
    assert.deepEqual(usageBefore.usedBy, [
      { id: newId, title: 'New API Sketch', files: ['photo.js'], count: 2 },
    ]);

    const assetRenameRes = await fetch(`${base}/api/assets/rename`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ from: 'images/file.png', to: 'fonts/Cover Art.PNG' }),
    });
    assert.equal(assetRenameRes.status, 200);
    const renamedAsset = await assetRenameRes.json();
    assert.equal(renamedAsset.from, 'images/file.png');
    assert.equal(renamedAsset.to, 'fonts/Cover_Art.png');
    assert.equal(renamedAsset.kind, 'file');
    assert.equal(renamedAsset.referenceCount, 2);
    assert.deepEqual(renamedAsset.referencesUpdated, [
      {
        sketchId: newId,
        file: 'photo.js',
        content: "// assets/fonts/Cover_Art.png\nloadImage('assets/fonts/Cover_Art.png');\n",
      },
    ]);
    assert.equal(fs.existsSync(path.join(fx.root, 'assets', 'images', 'file.png')), false);
    assert.equal(fs.existsSync(path.join(fx.root, 'assets', 'fonts', 'Cover_Art.png')), true);
    assert.equal(
      fs.readFileSync(path.join(fx.root, 'sketches', newId, 'photo.js'), 'utf8'),
      "// assets/fonts/Cover_Art.png\nloadImage('assets/fonts/Cover_Art.png');\n",
    );
    assert.equal((await fetch(`${base}/assets/images/file.png`)).status, 404);
    const movedAssetRes = await fetch(`${base}/assets/fonts/Cover_Art.png`);
    assert.equal(movedAssetRes.status, 200);
    assert.equal(movedAssetRes.headers.get('cache-control'), 'no-store');

    const assetRenameSame = await fetch(`${base}/api/assets/rename`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ from: 'fonts/Cover_Art.png', to: 'fonts/Cover Art.PNG' }),
    });
    assert.equal(assetRenameSame.status, 200);
    assert.equal((await assetRenameSame.json()).referenceCount, 0);

    const assetRenameUnsafe = await fetch(`${base}/api/assets/rename`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ from: 'fonts/Cover_Art.png', to: 'evil.js' }),
    });
    assert.equal(assetRenameUnsafe.status, 415);

    const assetRenameMissing = await fetch(`${base}/api/assets/rename`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ from: 'fonts/missing.png', to: 'x.png' }),
    });
    assert.equal(assetRenameMissing.status, 404);

    const delAssetRes = await fetch(`${base}/api/assets?path=${encodeURIComponent('fonts/Cover_Art.png')}`, {
      method: 'DELETE',
      headers: localHeaders,
    });
    assert.equal(delAssetRes.status, 200);
    assert.deepEqual(await delAssetRes.json(), { ok: true, path: 'fonts/Cover_Art.png', kind: 'file' });
    assert.equal((await fetch(`${base}/assets/fonts/Cover_Art.png`)).status, 404);

    const delFolderRes = await fetch(`${base}/api/assets?path=fonts`, { method: 'DELETE', headers: localHeaders });
    assert.equal(delFolderRes.status, 200);
    assert.deepEqual(await delFolderRes.json(), { ok: true, path: 'fonts', kind: 'folder' });
    assert.equal(fs.existsSync(path.join(fx.root, 'assets', 'fonts')), false);

    const delPhotoFile = await fetch(`${base}/api/sketches/${newId}/files/photo.js`, {
      method: 'DELETE',
      headers: localHeaders,
    });
    assert.equal(delPhotoFile.status, 200);
    assert.deepEqual((await delPhotoFile.json()).meta.files, ['artist.js']);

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
    assert.equal(fromSketchBody.entry.version, '0.1.0');
    assert.equal(fromSketchBody.updated, false);
    assert.equal(fromSketchBody.changed, true);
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
    assert.equal(againBody.changed, true);
    assert.equal(againBody.entry.version, '0.1.1');
    assert.equal(fs.readFileSync(path.join(fx.root, 'libs', 'artist.js'), 'utf8'), 'class Helper { v = 3; }\n');

    await fetch(`${base}/api/sketches/${newId}/files/artist.js`, {
      method: 'PUT',
      headers: { ...localHeaders, 'content-type': 'text/plain' },
      body: 'class Helper { v = 4; }\n',
    });
    const fromSketchMinor = await fetch(`${base}/api/libs/from-sketch`, {
      method: 'POST',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ sketchId: newId, file: 'artist.js', bump: 'minor' }),
    });
    assert.equal(fromSketchMinor.status, 200);
    const minorBody = await fromSketchMinor.json();
    assert.equal(minorBody.entry.version, '0.2.0');
    assert.equal(fs.readFileSync(path.join(fx.root, 'libs', 'history', 'artist', '0.2.0.js'), 'utf8'), 'class Helper { v = 4; }\n');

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
    assert.equal(libResult.entry.version, '0.1.0');
    assert.equal(libResult.changed, true);
    assert.equal(fs.existsSync(path.join(fx.root, 'libs', 'my_helper.js')), true);

    const libSame = await fetch(`${base}/api/libs`, {
      method: 'POST',
      headers: {
        ...localHeaders,
        'content-type': 'application/octet-stream',
        'x-filename': encodeURIComponent('My Helper.js'),
      },
      body: 'class MyHelper {}\n',
    });
    assert.equal(libSame.status, 200);
    const sameBody = await libSame.json();
    assert.equal(sameBody.changed, false);
    assert.equal(sameBody.entry.version, '0.1.0');

    const libUpdate = await fetch(`${base}/api/libs`, {
      method: 'POST',
      headers: {
        ...localHeaders,
        'content-type': 'application/octet-stream',
        'x-filename': encodeURIComponent('My Helper.js'),
      },
      body: 'class MyHelper { v = 2; }\n',
    });
    assert.equal(libUpdate.status, 200);
    const updateBody = await libUpdate.json();
    assert.equal(updateBody.changed, true);
    assert.equal(updateBody.entry.version, '0.1.1');
    assert.equal(fs.existsSync(path.join(fx.root, 'libs', 'history', 'my-helper', '0.1.0.js')), true);
    assert.equal(fs.existsSync(path.join(fx.root, 'libs', 'history', 'my-helper', '0.1.1.js')), true);
    assert.equal((await fetch(`${base}/libs/history/my-helper/0.1.0.js`)).status, 404);

    const libMinor = await fetch(`${base}/api/libs`, {
      method: 'POST',
      headers: {
        ...localHeaders,
        'content-type': 'application/octet-stream',
        'x-filename': encodeURIComponent('My Helper.js'),
        'x-bump': 'minor',
      },
      body: 'class MyHelper { v = 3; }\n',
    });
    assert.equal(libMinor.status, 200);
    assert.equal((await libMinor.json()).entry.version, '0.2.0');
    const libMajor = await fetch(`${base}/api/libs`, {
      method: 'POST',
      headers: {
        ...localHeaders,
        'content-type': 'application/octet-stream',
        'x-filename': encodeURIComponent('My Helper.js'),
        'x-bump': 'major',
      },
      body: 'class MyHelper { v = 4; }\n',
    });
    assert.equal(libMajor.status, 200);
    assert.equal((await libMajor.json()).entry.version, '1.0.0');
    const libBadBump = await fetch(`${base}/api/libs`, {
      method: 'POST',
      headers: {
        ...localHeaders,
        'content-type': 'application/octet-stream',
        'x-filename': encodeURIComponent('My Helper.js'),
        'x-bump': 'nope',
      },
      body: 'class MyHelper { v = 5; }\n',
    });
    assert.equal(libBadBump.status, 400);

    const setVersionRes = await fetch(`${base}/api/libs/my-helper/version`, {
      method: 'PUT',
      headers: { ...localHeaders, 'content-type': 'application/json' },
      body: JSON.stringify({ version: '2.3.4' }),
    });
    assert.equal(setVersionRes.status, 200);
    assert.equal((await setVersionRes.json()).entry.version, '2.3.4');
    assert.equal(
      (await fetch(`${base}/api/libs/my-helper/version`, {
        method: 'PUT',
        headers: { ...localHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ version: 'bad' }),
      })).status,
      400,
    );
    assert.equal(
      (await fetch(`${base}/api/libs/p5/version`, {
        method: 'PUT',
        headers: { ...localHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ version: '9.9.9' }),
      })).status,
      403,
    );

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

    // Unused library is deleted; used library is retired and stays in its sketches.
    const delUnusedRes = await fetch(`${base}/api/libs/artist`, { method: 'DELETE', headers: localHeaders });
    assert.equal(delUnusedRes.status, 200);
    const delUnusedBody = await delUnusedRes.json();
    assert.deepEqual({ retired: delUnusedBody.retired, usedBy: delUnusedBody.usedBy }, { retired: false, usedBy: 0 });
    assert.equal(delUnusedBody.registry.libraries.some((l) => l.id === 'artist'), false);

    const delUsedRes = await fetch(`${base}/api/libs/easing`, { method: 'DELETE', headers: localHeaders });
    assert.equal(delUsedRes.status, 200);
    const delUsedBody = await delUsedRes.json();
    assert.deepEqual({ retired: delUsedBody.retired, usedBy: delUsedBody.usedBy }, { retired: true, usedBy: 1 });
    assert.equal(delUsedBody.registry.libraries.find((l) => l.id === 'easing').retired, true);
    const usedSketch = await (await fetch(`${base}/api/sketches/${id}`, { headers: localHeaders })).json();
    assert.deepEqual(usedSketch.meta.libraries, ['easing']);
    const manifestAfterRetire = await (await fetch(`${base}/data/sketches.json`)).json();
    assert.deepEqual(
      manifestAfterRetire.sketches.find((sketch) => sketch.id === id).localLibraries,
      [{ name: 'easing.js', src: 'libs/easing.js', version: '0.1.0' }],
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

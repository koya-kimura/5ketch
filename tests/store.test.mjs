import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { makeFixture } from './helpers.mjs';
import {
  StoreError,
  addLibraryFromSketch,
  addLocalLibrary,
  addRemoteLibrary,
  buildManifest,
  buildRuntimePreviewHtml,
  createSketch,
  createSketchFile,
  deleteAsset,
  deleteSketch,
  deleteSketchFile,
  getSketchDetail,
  hasSketchThumbnail,
  listAssets,
  listSketchIds,
  readRegistry,
  readSketchMeta,
  removeLibrary,
  renameAsset,
  renameSketchFile,
  resolveInside,
  saveSketchFile,
  saveSketchMeta,
  saveSketchThumbnail,
  uploadAsset,
} from '../server/store.mjs';

/** @param {() => unknown} fn @param {string} code */
function expectStoreError(fn, code) {
  assert.throws(fn, (error) => {
    assert.equal(error instanceof StoreError, true, `expected StoreError, got ${error}`);
    assert.equal(error.code, code);
    return true;
  });
}

test('resolveInside blocks traversal and symlink escapes', () => {
  const fx = makeFixture();
  try {
    fs.mkdirSync(path.join(fx.root, 'sketches', 'abc'), { recursive: true });
    assert.equal(resolveInside(fx.root, 'sketches', 'abc'), path.join(fx.root, 'sketches', 'abc'));

    for (const bad of ['..', '.', '', 'a/b', 'a\\b', 'a\0b']) {
      expectStoreError(() => resolveInside(fx.root, 'sketches', bad), 'BAD_PATH');
    }

    const outside = fs.mkdtempSync(path.join(fx.root, '..', '5ketch-outside-'));
    try {
      fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
      fs.symlinkSync(outside, path.join(fx.root, 'sketches', 'evil'));
      expectStoreError(() => resolveInside(fx.root, 'sketches', 'evil'), 'BAD_PATH');
      expectStoreError(() => resolveInside(fx.root, 'sketches', 'evil', 'secret.txt'), 'BAD_PATH');

      fs.mkdirSync(path.join(fx.root, 'sketches', 'abc', 'assets'), { recursive: true });
      fs.symlinkSync(
        path.join(outside, 'secret.txt'),
        path.join(fx.root, 'sketches', 'abc', 'assets', 'leak.png'),
      );
      expectStoreError(() => resolveInside(fx.root, 'sketches', 'abc', 'assets', 'leak.png'), 'BAD_PATH');
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  } finally {
    fx.cleanup();
  }
});

test('createSketch creates template files with private defaults and unique ids', () => {
  const fx = makeFixture();
  try {
    const a = createSketch(fx.root, { title: 'My Work', date: new Date(2026, 11, 24) });
    assert.equal(a.meta.id, '2026-12-24-my-work');
    assert.equal(a.meta.public, false);
    assert.equal(a.meta.showCode, true);
    assert.equal(a.meta.license, 'ARR');
    assert.deepEqual(a.meta.files, ['sketch.js']);
    assert.deepEqual(a.meta.libraries, []);
    assert.equal(a.meta.createdAt, '2026-12-24');
    assert.equal(a.files['sketch.js'], '// template\nfunction setup() {}\n');
    assert.deepEqual(a.assets, []);
    assert.equal(fs.existsSync(path.join(fx.root, 'sketches', a.meta.id, 'assets')), true);

    const b = createSketch(fx.root, { title: 'My Work', date: new Date(2026, 11, 24) });
    assert.equal(b.meta.id, '2026-12-24-my-work-2');
    assert.equal(b.meta.title, 'My Work');

    const c = createSketch(fx.root, { title: '日本語', date: new Date(2026, 11, 24) });
    assert.equal(c.meta.id, '2026-12-24-sketch');
    assert.equal(c.meta.title, '日本語');

    // _template is not a sketch
    assert.deepEqual(
      listSketchIds(fx.root).filter((id) => id.startsWith('_')),
      [],
    );
  } finally {
    fx.cleanup();
  }
});

test('metadata updates own id/files and filter unknown libraries', () => {
  const fx = makeFixture();
  try {
    const { meta } = createSketch(fx.root, { title: 'Meta Test', date: new Date(2026, 11, 24) });
    const id = meta.id;
    createSketchFile(fx.root, id, { name: 'helper.js', content: '// helper\n' });

    const updated = saveSketchMeta(fx.root, id, {
      title: '  Renamed  ',
      tags: '#one, two',
      license: 'MIT',
      public: true,
      showCode: false,
      libraries: ['easing', 'missing', 'p5', 'p5-sound'],
      files: ['evil.js'],
      id: 'hacked',
    });
    assert.equal(updated.id, id);
    assert.equal(updated.title, 'Renamed');
    assert.deepEqual(updated.tags, ['one', 'two']);
    assert.equal(updated.license, 'MIT');
    assert.equal(updated.public, true);
    assert.equal(updated.showCode, false);
    assert.equal('pinned' in updated, false);
    assert.deepEqual(updated.libraries, ['easing', 'p5-sound']);
    assert.deepEqual(updated.files, ['sketch.js', 'helper.js']);
    assert.deepEqual(readSketchMeta(fx.root, id), updated);

    // Tags sent as an array work too; invalid license keeps the existing one.
    const again = saveSketchMeta(fx.root, id, { tags: ['a', ' b ', 'A'], license: 'NOPE', public: false });
    assert.deepEqual(again.tags, ['a', 'b']);
    assert.equal(again.license, 'MIT');
    assert.equal(again.public, false);
    assert.equal(again.title, 'Renamed');
  } finally {
    fx.cleanup();
  }
});

test('multi-file operations: add, save, rename, delete, and safety limits', () => {
  const fx = makeFixture();
  try {
    const { meta } = createSketch(fx.root, { title: 'Files', date: new Date(2026, 11, 24) });
    const id = meta.id;

    const added = createSketchFile(fx.root, id);
    assert.equal(added.name, 'tab_1.js');
    assert.equal(added.content, '// tab_1.js\n');
    assert.deepEqual(added.meta.files, ['sketch.js', 'tab_1.js']);

    const added2 = createSketchFile(fx.root, id, { name: 'helper.js', content: 'class Helper {}\n' });
    assert.deepEqual(added2.meta.files, ['sketch.js', 'tab_1.js', 'helper.js']);

    expectStoreError(() => createSketchFile(fx.root, id, { name: 'helper.js' }), 'FILE_EXISTS');
    expectStoreError(() => createSketchFile(fx.root, id, { name: '../evil.js' }), 'BAD_FILE_NAME');

    saveSketchFile(fx.root, id, 'helper.js', 'class Helper { v = 2; }\n');
    assert.equal(getSketchDetail(fx.root, id).files['helper.js'], 'class Helper { v = 2; }\n');
    expectStoreError(() => saveSketchFile(fx.root, id, 'other.js', 'x'), 'FILE_NOT_FOUND');
    expectStoreError(() => saveSketchFile(fx.root, id, '../x.js', 'x'), 'BAD_FILE_NAME');
    expectStoreError(() => saveSketchFile(fx.root, id, 'helper.js', 'x'.repeat(1_000_001)), 'TOO_LARGE');

    const renamed = renameSketchFile(fx.root, id, 'helper.js', 'artist.js');
    assert.deepEqual(renamed.files, ['sketch.js', 'tab_1.js', 'artist.js']);
    assert.equal(fs.existsSync(path.join(fx.root, 'sketches', id, 'helper.js')), false);
    assert.equal(fs.readFileSync(path.join(fx.root, 'sketches', id, 'artist.js'), 'utf8'), 'class Helper { v = 2; }\n');
    expectStoreError(() => renameSketchFile(fx.root, id, 'artist.js', 'tab_1.js'), 'FILE_EXISTS');
    expectStoreError(() => renameSketchFile(fx.root, id, 'missing.js', 'x.js'), 'FILE_NOT_FOUND');
    expectStoreError(() => renameSketchFile(fx.root, id, 'artist.js', '../x.js'), 'BAD_FILE_NAME');

    const afterDelete = deleteSketchFile(fx.root, id, 'artist.js');
    assert.deepEqual(afterDelete.files, ['sketch.js', 'tab_1.js']);
    assert.equal(fs.existsSync(path.join(fx.root, 'sketches', id, 'artist.js')), false);
    deleteSketchFile(fx.root, id, 'tab_1.js');
    expectStoreError(() => deleteSketchFile(fx.root, id, 'sketch.js'), 'LAST_FILE');

    // no temp files left behind
    const leftovers = fs.readdirSync(path.join(fx.root, 'sketches', id)).filter((name) => name.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);
  } finally {
    fx.cleanup();
  }
});

test('asset upload sanitizes, dedupes, lists and deletes; JS and unsafe types are rejected', () => {
  const fx = makeFixture();
  try {
    const { meta } = createSketch(fx.root, { title: 'Assets', date: new Date(2026, 11, 24) });
    const id = meta.id;

    const first = uploadAsset(fx.root, id, 'My Photo (1).PNG', Buffer.from([1, 2, 3]));
    assert.equal(first.name, 'My_Photo_1.png');
    assert.equal(first.path, 'assets/My_Photo_1.png');
    assert.equal(first.size, 3);
    const second = uploadAsset(fx.root, id, 'My Photo (1).PNG', Buffer.from([4]));
    assert.equal(second.name, 'My_Photo_1-2.png');
    const third = uploadAsset(fx.root, id, 'data.json', Buffer.from('{}'));
    assert.equal(third.name, 'data.json');

    assert.deepEqual(listAssets(fx.root, id).map((a) => a.name), ['data.json', 'My_Photo_1-2.png', 'My_Photo_1.png']);

    expectStoreError(() => uploadAsset(fx.root, id, 'evil.html', Buffer.from('<script>')), 'UNSUPPORTED_TYPE');
    expectStoreError(() => uploadAsset(fx.root, id, 'evil.js', Buffer.from('x')), 'USE_CODE_UPLOAD');
    expectStoreError(() => uploadAsset(fx.root, id, 'pic.png', Buffer.alloc(0)), 'EMPTY_FILE');
    expectStoreError(() => uploadAsset(fx.root, id, 'noext', Buffer.from('x')), 'UNSUPPORTED_TYPE');

    deleteAsset(fx.root, id, 'data.json');
    assert.equal(listAssets(fx.root, id).some((a) => a.name === 'data.json'), false);
    expectStoreError(() => deleteAsset(fx.root, id, 'data.json'), 'ASSET_NOT_FOUND');
    expectStoreError(() => deleteAsset(fx.root, id, '../sketch.js'), 'BAD_ASSET_NAME');
  } finally {
    fx.cleanup();
  }
});

test('renameAsset sanitizes names, rejects collisions/unsafe types and keeps listing sorted', () => {
  const fx = makeFixture();
  try {
    const { meta: base } = createSketch(fx.root, { title: 'Asset Rename', date: new Date(2026, 11, 24) });
    const id = base.id;
    uploadAsset(fx.root, id, 'My Photo (1).PNG', Buffer.from([1, 2, 3]));

    const renamed = renameAsset(fx.root, id, 'My_Photo_1.png', 'Cover Photo.PNG');
    assert.deepEqual(renamed, { name: 'Cover_Photo.png', path: 'assets/Cover_Photo.png', size: 3 });
    const assetsDir = path.join(fx.root, 'sketches', id, 'assets');
    assert.equal(fs.existsSync(path.join(assetsDir, 'My_Photo_1.png')), false);
    assert.equal(fs.existsSync(path.join(assetsDir, 'Cover_Photo.png')), true);

    // same normalized name is a no-op
    assert.deepEqual(renameAsset(fx.root, id, 'Cover_Photo.png', 'Cover Photo.PNG'), {
      name: 'Cover_Photo.png',
      path: 'assets/Cover_Photo.png',
      size: 3,
    });

    uploadAsset(fx.root, id, 'other.png', Buffer.from([9]));
    expectStoreError(() => renameAsset(fx.root, id, 'Cover_Photo.png', 'other.png'), 'ASSET_EXISTS');
    expectStoreError(() => renameAsset(fx.root, id, 'Cover_Photo.png', 'evil.html'), 'UNSUPPORTED_TYPE');
    expectStoreError(() => renameAsset(fx.root, id, 'Cover_Photo.png', 'script.js'), 'USE_CODE_UPLOAD');
    expectStoreError(() => renameAsset(fx.root, id, 'Cover_Photo.png', '   '), 'BAD_ASSET_NAME');
    expectStoreError(() => renameAsset(fx.root, id, 'missing.png', 'x.png'), 'ASSET_NOT_FOUND');
    expectStoreError(() => renameAsset(fx.root, id, '../sketch.js', 'x.png'), 'BAD_ASSET_NAME');
    assert.deepEqual(listAssets(fx.root, id).map((asset) => asset.name), ['Cover_Photo.png', 'other.png']);
  } finally {
    fx.cleanup();
  }
});

test('libraries: add local/remote, update, remove cleans sketches, builtin is protected', () => {
  const fx = makeFixture();
  try {
    const { meta } = createSketch(fx.root, { title: 'Libs', date: new Date(2026, 11, 24) });
    const id = meta.id;

    const local = addLocalLibrary(fx.root, 'My Class.js', Buffer.from('class MyClass {}\n'));
    assert.equal(local.updated, false);
    assert.equal(local.entry.id, 'my-class');
    assert.equal(local.entry.src, 'libs/My_Class.js');
    assert.equal(fs.readFileSync(path.join(fx.root, 'libs', 'My_Class.js'), 'utf8'), 'class MyClass {}\n');

    const updated = addLocalLibrary(fx.root, 'My Class.js', Buffer.from('class MyClass { v = 2; }\n'));
    assert.equal(updated.updated, true);
    assert.equal(updated.entry.id, 'my-class');
    assert.equal(readRegistry(fx.root).libraries.filter((l) => l.id === 'my-class').length, 1);

    const remote = addRemoteLibrary(fx.root, 'https://cdn.example.com/lib/Noise.js');
    assert.equal(remote.entry.id, 'noise');
    assert.equal(remote.entry.url, 'https://cdn.example.com/lib/Noise.js');
    assert.equal(remote.entry.name, 'Noise.js');
    expectStoreError(() => addRemoteLibrary(fx.root, 'ftp://example.com/x.js'), 'BAD_URL');
    expectStoreError(() => addRemoteLibrary(fx.root, 'https://user:pass@example.com/x.js'), 'BAD_URL');
    expectStoreError(() => addLocalLibrary(fx.root, 'p5.min.js', Buffer.from('//x')), 'RESERVED_NAME');

    saveSketchMeta(fx.root, id, { libraries: ['my-class', 'noise'] });
    assert.deepEqual(readSketchMeta(fx.root, id).libraries, ['my-class', 'noise']);

    const html = buildRuntimePreviewHtml(fx.root, id);
    const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
    assert.deepEqual(srcs, [
      '../../libs/p5.min.js',
      '../../libs/My_Class.js',
      'https://cdn.example.com/lib/Noise.js',
      './sketch.js',
    ]);

    removeLibrary(fx.root, 'my-class');
    assert.equal(fs.existsSync(path.join(fx.root, 'libs', 'My_Class.js')), false);
    assert.deepEqual(readSketchMeta(fx.root, id).libraries, ['noise']);

    removeLibrary(fx.root, 'noise');
    assert.deepEqual(readSketchMeta(fx.root, id).libraries, []);
    expectStoreError(() => removeLibrary(fx.root, 'p5'), 'BUILTIN_LIBRARY');
    expectStoreError(() => removeLibrary(fx.root, 'missing'), 'LIB_NOT_FOUND');

    // registry.json stays normalized and p5 stays first
    const registry = readRegistry(fx.root);
    assert.equal(registry.libraries[0].id, 'p5');
    assert.equal(registry.libraries[0].builtin, true);
  } finally {
    fx.cleanup();
  }
});

test('add library from a sketch JS file', () => {
  const fx = makeFixture();
  try {
    const source = createSketch(fx.root, { title: 'Lib Source', date: new Date(2026, 11, 23) });
    const sourceId = source.meta.id;
    createSketchFile(fx.root, sourceId, { name: 'helpers.js', content: 'class Helpers { v = 1; }\n' });
    const other = createSketch(fx.root, { title: 'Other Work', date: new Date(2026, 11, 24) });

    const added = addLibraryFromSketch(fx.root, sourceId, 'helpers.js');
    assert.equal(added.updated, false);
    assert.equal(added.entry.id, 'helpers');
    assert.equal(added.entry.name, 'helpers.js');
    assert.equal(added.entry.src, 'libs/helpers.js');
    assert.deepEqual(added.source, { sketchId: sourceId, file: 'helpers.js' });
    assert.equal(fs.readFileSync(path.join(fx.root, 'libs', 'helpers.js'), 'utf8'), 'class Helpers { v = 1; }\n');
    assert.equal(readRegistry(fx.root).libraries.filter((l) => l.id === 'helpers').length, 1);

    // Editing the sketch tab and adding it again updates the registered library content.
    saveSketchFile(fx.root, sourceId, 'helpers.js', 'class Helpers { v = 2; }\n');
    const updated = addLibraryFromSketch(fx.root, sourceId, 'helpers.js');
    assert.equal(updated.updated, true);
    assert.equal(updated.entry.id, 'helpers');
    assert.equal(fs.readFileSync(path.join(fx.root, 'libs', 'helpers.js'), 'utf8'), 'class Helpers { v = 2; }\n');
    assert.equal(readRegistry(fx.root).libraries.filter((l) => l.id === 'helpers').length, 1);

    expectStoreError(() => addLibraryFromSketch(fx.root, '../evil', 'sketch.js'), 'BAD_SKETCH_ID');
    expectStoreError(() => addLibraryFromSketch(fx.root, sourceId, '../sketch.js'), 'BAD_FILE_NAME');
    expectStoreError(() => addLibraryFromSketch(fx.root, sourceId, 'missing.js'), 'FILE_NOT_FOUND');
    createSketchFile(fx.root, sourceId, { name: 'p5.min.js', content: '// not p5\n' });
    expectStoreError(() => addLibraryFromSketch(fx.root, sourceId, 'p5.min.js'), 'RESERVED_NAME');
  } finally {
    fx.cleanup();
  }
});

test('thumbnails: save WebP, expose thumbUrl in dev/public manifests only when present', () => {
  const fx = makeFixture();
  try {
    const pub = createSketch(fx.root, { title: 'Public Thumb', date: new Date(2026, 11, 20) });
    saveSketchMeta(fx.root, pub.meta.id, { public: true });
    const draft = createSketch(fx.root, { title: 'Draft Thumb', date: new Date(2026, 11, 21) });
    assert.equal(hasSketchThumbnail(fx.root, pub.meta.id), false);
    assert.equal(buildManifest(fx.root, { mode: 'dev' }).sketches.find((s) => s.id === pub.meta.id).thumbUrl, null);

    const bytes = Buffer.from('RIFFxxxxWEBP');
    const saved = saveSketchThumbnail(fx.root, pub.meta.id, bytes);
    assert.equal(saved.path, `sketches/${pub.meta.id}/thumb.webp`);
    assert.equal(saved.size, bytes.length);
    assert.equal(hasSketchThumbnail(fx.root, pub.meta.id), true);
    assert.equal(fs.readFileSync(path.join(fx.root, 'sketches', pub.meta.id, 'thumb.webp'), 'utf8'), 'RIFFxxxxWEBP');

    const dev = buildManifest(fx.root, { mode: 'dev' });
    assert.equal(dev.sketches.find((s) => s.id === pub.meta.id).thumbUrl, `sketches/${pub.meta.id}/thumb.webp`);
    assert.equal(dev.sketches.find((s) => s.id === draft.meta.id).thumbUrl, null);
    const pubManifest = buildManifest(fx.root, { mode: 'public' });
    assert.equal(pubManifest.sketches.length, 1);
    assert.equal(pubManifest.sketches[0].thumbUrl, `sketches/${pub.meta.id}/thumb.webp`);

    // A private thumbnail may exist locally but must never enter the public manifest.
    saveSketchThumbnail(fx.root, draft.meta.id, bytes);
    assert.equal(buildManifest(fx.root, { mode: 'dev' }).sketches.find((s) => s.id === draft.meta.id).thumbUrl, `sketches/${draft.meta.id}/thumb.webp`);
    assert.equal(JSON.stringify(buildManifest(fx.root, { mode: 'public' })).includes(draft.meta.id), false);

    expectStoreError(() => saveSketchThumbnail(fx.root, '../evil', bytes), 'BAD_SKETCH_ID');
    expectStoreError(() => saveSketchThumbnail(fx.root, pub.meta.id, Buffer.alloc(0)), 'EMPTY_FILE');
    expectStoreError(() => saveSketchThumbnail(fx.root, pub.meta.id, Buffer.alloc(2_000_001)), 'TOO_LARGE');
    expectStoreError(() => saveSketchThumbnail(fx.root, pub.meta.id, Buffer.from('not-a-webp')), 'BAD_THUMBNAIL');
    expectStoreError(() => saveSketchThumbnail(fx.root, 'missing-sketch', bytes), 'SKETCH_NOT_FOUND');
  } finally {
    fx.cleanup();
  }
});

test('manifest includes drafts only in dev mode; public mode is sorted newest first', () => {
  const fx = makeFixture();
  try {
    const pub = createSketch(fx.root, { title: 'Public One', date: new Date(2026, 11, 20) });
    saveSketchMeta(fx.root, pub.meta.id, { public: true, license: 'MIT' });
    const draft = createSketch(fx.root, { title: 'Draft Two', date: new Date(2026, 11, 24) });
    const future = createSketch(fx.root, { title: 'Newest', date: new Date(2026, 11, 25) });
    saveSketchMeta(fx.root, future.meta.id, { public: true });

    const dev = buildManifest(fx.root, { mode: 'dev' });
    assert.equal(dev.sketches.length, 3);
    assert.deepEqual(dev.sketches.map((s) => s.id), [
      '2026-12-25-newest',
      '2026-12-24-draft-two',
      '2026-12-20-public-one',
    ]);
    assert.equal(dev.sketches[0].previewUrl, 'sketches/2026-12-25-newest/__preview.html');
    const draftEntry = dev.sketches.find((s) => s.id === draft.meta.id);
    assert.equal(draftEntry.public, false);
    assert.equal(draftEntry.thumbUrl, null);
    assert.equal(draftEntry.previewUrl, `sketches/${draft.meta.id}/__preview.html`);

    const pubManifest = buildManifest(fx.root, { mode: 'public' });
    assert.deepEqual(pubManifest.sketches.map((s) => s.id), ['2026-12-25-newest', '2026-12-20-public-one']);
    assert.equal(pubManifest.sketches.every((s) => s.public === true), true);
    assert.equal(pubManifest.sketches[0].previewUrl, 'sketches/2026-12-25-newest/index.html');
    assert.equal(JSON.stringify(pubManifest).includes('draft-two'), false);
    // manifest entries never expose absolute paths
    assert.equal(JSON.stringify(pubManifest).includes(fx.root), false);

    deleteSketch(fx.root, draft.meta.id);
    assert.equal(fs.existsSync(path.join(fx.root, 'sketches', draft.meta.id)), false);
    assert.equal(listSketchIds(fx.root).length, 2);
  } finally {
    fx.cleanup();
  }
});

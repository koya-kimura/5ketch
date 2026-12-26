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
  hasSketchThumbnail,
  listAssetLibrary,
  listSketchIds,
  readRegistry,
  readSketchMeta,
  removeLibrary,
  renameAssetPath,
  setLibraryVersion,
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
    assert.equal('assets' in a, false);
    assert.equal(fs.existsSync(path.join(fx.root, 'sketches', a.meta.id, 'assets')), false);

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

test('shared asset library: nested folders, upload dedupe, sanitize, list and delete', () => {
  const fx = makeFixture();
  try {
    const first = uploadAsset(fx.root, '', 'My Photo (1).PNG', Buffer.from([1, 2, 3]));
    assert.deepEqual(first, { name: 'My_Photo_1.png', path: 'My_Photo_1.png', size: 3 });
    const second = uploadAsset(fx.root, '', 'My Photo (1).PNG', Buffer.from([4]));
    assert.equal(second.path, 'My_Photo_1-2.png');
    const third = uploadAsset(fx.root, 'images/My Pics', 'Cover Photo.PNG', Buffer.from([5, 6]));
    assert.deepEqual(third, { name: 'Cover_Photo.png', path: 'images/My_Pics/Cover_Photo.png', size: 2 });
    const fourth = uploadAsset(fx.root, 'assets/fonts', 'Body Text.ttf', Buffer.from('font'));
    assert.deepEqual(fourth, { name: 'Body_Text.ttf', path: 'fonts/Body_Text.ttf', size: 4 });

    assert.deepEqual(createAssetFolder(fx.root, 'icons/ui'), { path: 'icons/ui' });
    expectStoreError(() => createAssetFolder(fx.root, 'icons/ui'), 'FOLDER_EXISTS');
    expectStoreError(() => createAssetFolder(fx.root, '   '), 'BAD_ASSET_PATH');
    expectStoreError(() => createAssetFolder(fx.root, '../evil'), 'BAD_ASSET_PATH');

    const library = listAssetLibrary(fx.root);
    assert.deepEqual(library.folders, ['fonts', 'icons', 'icons/ui', 'images', 'images/My_Pics'].sort((a, b) => a.localeCompare(b)));
    assert.deepEqual(
      library.assets.map((asset) => asset.path),
      ['fonts/Body_Text.ttf', 'images/My_Pics/Cover_Photo.png', 'My_Photo_1-2.png', 'My_Photo_1.png'].sort((a, b) => a.localeCompare(b)),
    );

    expectStoreError(() => uploadAsset(fx.root, '', 'evil.html', Buffer.from('<script>')), 'UNSUPPORTED_TYPE');
    expectStoreError(() => uploadAsset(fx.root, '', 'evil.js', Buffer.from('x')), 'USE_CODE_UPLOAD');
    expectStoreError(() => uploadAsset(fx.root, '', 'pic.png', Buffer.alloc(0)), 'EMPTY_FILE');
    expectStoreError(() => uploadAsset(fx.root, '', 'noext', Buffer.from('x')), 'UNSUPPORTED_TYPE');
    expectStoreError(() => uploadAsset(fx.root, '../outside', 'x.png', Buffer.from('x')), 'BAD_ASSET_PATH');

    assert.deepEqual(deleteAssetPath(fx.root, 'images/My_Pics/Cover_Photo.png'), {
      path: 'images/My_Pics/Cover_Photo.png',
      kind: 'file',
    });
    assert.equal(fs.existsSync(path.join(fx.root, 'assets', 'images', 'My_Pics', 'Cover_Photo.png')), false);
    expectStoreError(() => deleteAssetPath(fx.root, 'images/My_Pics/Cover_Photo.png'), 'ASSET_NOT_FOUND');
    assert.deepEqual(deleteAssetPath(fx.root, 'images'), { path: 'images', kind: 'folder' });
    assert.equal(fs.existsSync(path.join(fx.root, 'assets', 'images')), false);
    expectStoreError(() => deleteAssetPath(fx.root, '../sketch.js'), 'BAD_ASSET_PATH');
    expectStoreError(() => deleteAssetPath(fx.root, ''), 'BAD_ASSET_PATH');
    assert.deepEqual(listAssetLibrary(fx.root).folders, ['fonts', 'icons', 'icons/ui']);
  } finally {
    fx.cleanup();
  }
});

test('renameAssetPath moves files/folders, rewrites static sketch references and reports usage', () => {
  const fx = makeFixture();
  try {
    const sketchA = createSketch(fx.root, { title: 'Use Assets', date: new Date(2026, 11, 24) });
    const sketchB = createSketch(fx.root, { title: 'Second Use', date: new Date(2026, 11, 24) });
    const sketchC = createSketch(fx.root, { title: 'Unrelated', date: new Date(2026, 11, 24) });
    const idA = sketchA.meta.id;
    const idB = sketchB.meta.id;
    const idC = sketchC.meta.id;
    createSketchFile(fx.root, idA, { name: 'helper.js', content: '// no asset refs here\n' });
    saveSketchFile(
      fx.root,
      idA,
      'sketch.js',
      [
        '// assets/images/photo.png in a comment',
        "const a = 'assets/images/photo.png';",
        'const b = "./assets/images/photo.png?v=1";',
        "const c = 'assets/images2/other.png';",
        "const d = 'myassets/images/photo.png';",
        "const e = 'assets/images/photo.png2';",
        "const f = 'assets/images/photo.png';",
        '',
      ].join('\n'),
    );
    saveSketchFile(
      fx.root,
      idB,
      'sketch.js',
      "loadImage('assets/images/photo.png');\nloadImage('assets/images/photo.png');\n",
    );
    saveSketchFile(fx.root, idC, 'sketch.js', "loadImage('assets/images2/other.png');\n");
    uploadAsset(fx.root, 'images', 'photo.png', Buffer.from([1, 2, 3]));
    uploadAsset(fx.root, 'images2', 'other.png', Buffer.from([4]));

    // Rename inside the same folder (target sanitized); static references rewritten with boundaries intact.
    const renamed = renameAssetPath(fx.root, 'images/photo.png', 'images/Cover Photo.PNG');
    assert.equal(renamed.from, 'images/photo.png');
    assert.equal(renamed.to, 'images/Cover_Photo.png');
    assert.equal(renamed.kind, 'file');
    assert.equal(renamed.referenceCount, 6); // A: 4, B: 2
    assert.deepEqual(
      renamed.referencesUpdated.map((update) => `${update.sketchId}/${update.file}`).sort(),
      [`${idA}/sketch.js`, `${idB}/sketch.js`].sort(),
    );
    assert.equal(
      fs.readFileSync(path.join(fx.root, 'sketches', idA, 'sketch.js'), 'utf8'),
      [
        '// assets/images/Cover_Photo.png in a comment',
        "const a = 'assets/images/Cover_Photo.png';",
        'const b = "./assets/images/Cover_Photo.png?v=1";',
        "const c = 'assets/images2/other.png';",
        "const d = 'myassets/images/photo.png';",
        "const e = 'assets/images/photo.png2';",
        "const f = 'assets/images/Cover_Photo.png';",
        '',
      ].join('\n'),
    );
    assert.equal(fs.readFileSync(path.join(fx.root, 'sketches', idA, 'helper.js'), 'utf8'), '// no asset refs here\n');
    assert.equal(
      fs.readFileSync(path.join(fx.root, 'sketches', idB, 'sketch.js'), 'utf8'),
      "loadImage('assets/images/Cover_Photo.png');\nloadImage('assets/images/Cover_Photo.png');\n",
    );
    assert.equal(
      renamed.referencesUpdated.find((update) => update.sketchId === idB).content,
      "loadImage('assets/images/Cover_Photo.png');\nloadImage('assets/images/Cover_Photo.png');\n",
    );
    assert.equal(fs.existsSync(path.join(fx.root, 'assets', 'images', 'photo.png')), false);
    assert.equal(fs.existsSync(path.join(fx.root, 'assets', 'images', 'Cover_Photo.png')), true);

    const usage = assetUsage(fx.root, 'images/Cover_Photo.png');
    assert.equal(usage.kind, 'file');
    assert.equal(usage.total, 2);
    assert.equal(usage.references, 6);
    const usageA = usage.usedBy.find((item) => item.id === idA);
    assert.equal(usageA.title, 'Use Assets');
    assert.deepEqual(usageA.files, ['sketch.js']);
    assert.equal(usageA.count, 4);

    // Same destination is a no-op.
    const noop = renameAssetPath(fx.root, 'images/Cover_Photo.png', 'assets/images/Cover Photo.PNG');
    assert.equal(noop.to, 'images/Cover_Photo.png');
    assert.deepEqual(noop.referencesUpdated, []);
    assert.equal(noop.referenceCount, 0);

    // Move file into a new nested folder: parents are created automatically and references follow.
    const moved = renameAssetPath(fx.root, 'images/Cover_Photo.png', 'gallery/covers/Hero.PNG');
    assert.equal(moved.to, 'gallery/covers/Hero.png');
    assert.equal(moved.kind, 'file');
    assert.equal(moved.referenceCount, 6);
    assert.equal(fs.existsSync(path.join(fx.root, 'assets', 'gallery', 'covers', 'Hero.png')), true);
    const contentAAfterMove = fs.readFileSync(path.join(fx.root, 'sketches', idA, 'sketch.js'), 'utf8');
    assert.ok(contentAAfterMove.includes('const b = "./assets/gallery/covers/Hero.png?v=1";'));
    assert.ok(contentAAfterMove.includes("'myassets/images/photo.png'"));
    assert.ok(contentAAfterMove.includes("'assets/images2/other.png'"));

    // Folder rename rewrites the prefix in every sketch.
    const folderRenamed = renameAssetPath(fx.root, 'gallery', 'My Gallery');
    assert.equal(folderRenamed.kind, 'folder');
    assert.equal(folderRenamed.to, 'My_Gallery');
    assert.equal(folderRenamed.referenceCount, 6);
    assert.ok(
      fs
        .readFileSync(path.join(fx.root, 'sketches', idA, 'sketch.js'), 'utf8')
        .includes('const b = "./assets/My_Gallery/covers/Hero.png?v=1";'),
    );
    assert.equal(fs.existsSync(path.join(fx.root, 'assets', 'My_Gallery', 'covers', 'Hero.png')), true);
    assert.equal(assetUsage(fx.root, 'images2/other.png').usedBy[0].id, idC);

    // Folder usage matches `assets/images/` but not `assets/images2/`.
    saveSketchFile(
      fx.root,
      idC,
      'sketch.js',
      "loadImage('assets/images/any.png');\nloadImage('assets/images2/other.png');\n",
    );
    uploadAsset(fx.root, 'images', 'any.png', Buffer.from([7]));
    const folderUsage = assetUsage(fx.root, 'images');
    assert.equal(folderUsage.kind, 'folder');
    assert.equal(folderUsage.total, 2); // A's leftover 'assets/images/photo.png2' + C's any.png
    assert.equal(folderUsage.references, 2);
    assert.equal(folderUsage.usedBy.find((item) => item.id === idA).count, 1);
    assert.equal(folderUsage.usedBy.find((item) => item.id === idC).count, 1); // images2 excluded

    // Invalid moves and collisions leave files untouched.
    expectStoreError(() => renameAssetPath(fx.root, 'My_Gallery', 'My_Gallery/covers/inner'), 'BAD_TARGET');
    uploadAsset(fx.root, 'images', 'taken.png', Buffer.from([8]));
    expectStoreError(() => renameAssetPath(fx.root, 'images/any.png', 'images/taken.png'), 'ASSET_EXISTS');
    expectStoreError(() => renameAssetPath(fx.root, 'images/any.png', 'images/evil.html'), 'UNSUPPORTED_TYPE');
    expectStoreError(() => renameAssetPath(fx.root, 'images/any.png', 'images/script.js'), 'USE_CODE_UPLOAD');
    expectStoreError(() => renameAssetPath(fx.root, 'images/any.png', '../outside.png'), 'BAD_ASSET_PATH');
    expectStoreError(() => renameAssetPath(fx.root, 'images/any.png', ''), 'BAD_ASSET_PATH');
    expectStoreError(() => renameAssetPath(fx.root, 'images/missing.png', 'x.png'), 'ASSET_NOT_FOUND');
    assert.equal(fs.existsSync(path.join(fx.root, 'assets', 'images', 'any.png')), true);
  } finally {
    fx.cleanup();
  }
});

test('libraries: add local/remote, update, remove cleans sketches, builtin is protected', () => {
  const fx = makeFixture();
  try {
    const { meta } = createSketch(fx.root, { title: 'Libs', date: new Date(2026, 11, 24) });
    const id = meta.id;

    // Case-insensitive basename / display-name matching updates the existing seeded easing library.
    const easingUpdated = addLocalLibrary(fx.root, 'Easing.js', Buffer.from('const Easing = { v: 2 };\n'));
    assert.equal(easingUpdated.updated, true);
    assert.equal(easingUpdated.changed, true);
    assert.equal(easingUpdated.entry.id, 'easing');
    assert.equal(easingUpdated.entry.src, 'libs/easing.js');
    assert.equal(easingUpdated.entry.version, '0.1.1');
    assert.equal(readRegistry(fx.root).libraries.filter((l) => l.id === 'easing').length, 1);
    assert.equal(fs.readFileSync(path.join(fx.root, 'libs', 'easing.js'), 'utf8'), 'const Easing = { v: 2 };\n');

    const local = addLocalLibrary(fx.root, 'My Class.js', Buffer.from('class MyClass {}\n'));
    assert.equal(local.updated, false);
    assert.equal(local.changed, true);
    assert.equal(local.entry.id, 'my-class');
    assert.equal(local.entry.src, 'libs/my_class.js');
    assert.equal(local.entry.version, '0.1.0');
    assert.equal(fs.readFileSync(path.join(fx.root, 'libs', 'my_class.js'), 'utf8'), 'class MyClass {}\n');
    assert.equal(
      fs.readFileSync(path.join(fx.root, 'libs', 'history', 'my-class', '0.1.0.js'), 'utf8'),
      'class MyClass {}\n',
    );

    // Identical content does not rewrite the file or bump the version.
    const same = addLocalLibrary(fx.root, 'My Class.js', Buffer.from('class MyClass {}\n'));
    assert.equal(same.updated, true);
    assert.equal(same.changed, false);
    assert.equal(same.entry.version, '0.1.0');

    const updated = addLocalLibrary(fx.root, 'My Class.js', Buffer.from('class MyClass { v = 2; }\n'));
    assert.equal(updated.updated, true);
    assert.equal(updated.changed, true);
    assert.equal(updated.entry.id, 'my-class');
    assert.equal(updated.entry.version, '0.1.1');
    assert.equal(readRegistry(fx.root).libraries.filter((l) => l.id === 'my-class').length, 1);
    assert.equal(
      fs.readFileSync(path.join(fx.root, 'libs', 'history', 'my-class', '0.1.1.js'), 'utf8'),
      'class MyClass { v = 2; }\n',
    );
    assert.equal(
      fs.readFileSync(path.join(fx.root, 'libs', 'history', 'my-class', '0.1.0.js'), 'utf8'),
      'class MyClass {}\n',
    );

    const manual = setLibraryVersion(fx.root, 'my-class', '1.2.3');
    assert.equal(manual.entry.version, '1.2.3');
    assert.equal(readRegistry(fx.root).libraries.find((l) => l.id === 'my-class').version, '1.2.3');
    assert.equal(
      fs.readFileSync(path.join(fx.root, 'libs', 'history', 'my-class', '1.2.3.js'), 'utf8'),
      'class MyClass { v = 2; }\n',
    );
    const afterManual = addLocalLibrary(fx.root, 'My Class.js', Buffer.from('class MyClass { v = 3; }\n'));
    assert.equal(afterManual.entry.version, '1.2.4');
    assert.equal(
      fs.readFileSync(path.join(fx.root, 'libs', 'history', 'my-class', '1.2.4.js'), 'utf8'),
      'class MyClass { v = 3; }\n',
    );
    expectStoreError(() => setLibraryVersion(fx.root, 'my-class', 'v1.2.3'), 'BAD_VERSION');
    expectStoreError(() => setLibraryVersion(fx.root, 'p5', '1.2.3'), 'BUILTIN_LIBRARY');
    expectStoreError(() => setLibraryVersion(fx.root, 'missing', '1.2.3'), 'LIB_NOT_FOUND');
    expectStoreError(() => setLibraryVersion(fx.root, '../evil', '1.2.3'), 'BAD_LIB_ID');

    const remote = addRemoteLibrary(fx.root, 'https://cdn.example.com/lib/Noise.js');
    assert.equal(remote.entry.id, 'noise');
    assert.equal(remote.entry.url, 'https://cdn.example.com/lib/Noise.js');
    assert.equal(remote.entry.name, 'Noise.js');
    expectStoreError(() => addRemoteLibrary(fx.root, 'ftp://example.com/x.js'), 'BAD_URL');
    expectStoreError(() => addRemoteLibrary(fx.root, 'https://user:pass@example.com/x.js'), 'BAD_URL');
    expectStoreError(() => addLocalLibrary(fx.root, 'p5.min.js', Buffer.from('//x')), 'RESERVED_NAME');
    expectStoreError(() => addLocalLibrary(fx.root, 'p5.js', Buffer.from('//x')), 'RESERVED_NAME');

    saveSketchMeta(fx.root, id, { libraries: ['my-class', 'noise'] });
    assert.deepEqual(readSketchMeta(fx.root, id).libraries, ['my-class', 'noise']);

    const html = buildRuntimePreviewHtml(fx.root, id);
    const srcs = [...html.matchAll(/<script src="([^"]+)"[^>]*><\/script>/g)].map((m) => m[1]);
    assert.ok(html.includes('<base href="../../">'));
    assert.ok(html.includes('5ketch:console'));
    assert.deepEqual(srcs, [
      'libs/p5.js', // dev preview: unminified p5 with Friendly Error System
      'libs/my_class.js',
      'https://cdn.example.com/lib/Noise.js',
      `sketches/${id}/sketch.js`,
    ]);

    // Used libraries are retired (hidden from the LIB list) but kept for existing sketches.
    const retiredLocal = removeLibrary(fx.root, 'my-class');
    assert.deepEqual({ retired: retiredLocal.retired, usedBy: retiredLocal.usedBy }, { retired: true, usedBy: 1 });
    assert.equal(fs.existsSync(path.join(fx.root, 'libs', 'my_class.js')), true);
    assert.deepEqual(readSketchMeta(fx.root, id).libraries, ['my-class', 'noise']);
    const retiredEntry = readRegistry(fx.root).libraries.find((l) => l.id === 'my-class');
    assert.equal(retiredEntry.retired, true);
    assert.equal(retiredEntry.version, '1.2.4');
    assert.ok(buildRuntimePreviewHtml(fx.root, id).includes('libs/my_class.js'));

    const retiredRemote = removeLibrary(fx.root, 'noise');
    assert.deepEqual({ retired: retiredRemote.retired, usedBy: retiredRemote.usedBy }, { retired: true, usedBy: 1 });
    assert.deepEqual(readSketchMeta(fx.root, id).libraries, ['my-class', 'noise']);
    assert.equal(readRegistry(fx.root).libraries.find((l) => l.id === 'noise').retired, true);
    // Saving sketch metadata still accepts retired libraries still referenced by the sketch.
    assert.deepEqual(
      saveSketchMeta(fx.root, id, { libraries: ['my-class', 'noise'] }).libraries,
      ['my-class', 'noise'],
    );

    // Re-adding the same local library revives it (and bumps PATCH when content changes).
    const revived = addLocalLibrary(fx.root, 'My Class.js', Buffer.from('class MyClass { v = 4; }\n'));
    assert.equal(revived.updated, true);
    assert.equal(revived.changed, true);
    assert.equal(revived.entry.retired, undefined);
    assert.equal(revived.entry.version, '1.2.5');

    // Unused libraries are removed from the registry and their files are deleted.
    addLocalLibrary(fx.root, 'Unused.js', Buffer.from('// unused\n'));
    const removedUnused = removeLibrary(fx.root, 'unused');
    assert.deepEqual({ retired: removedUnused.retired, usedBy: removedUnused.usedBy }, { retired: false, usedBy: 0 });
    assert.equal(fs.existsSync(path.join(fx.root, 'libs', 'Unused.js')), false);
    assert.equal(readRegistry(fx.root).libraries.some((l) => l.id === 'unused'), false);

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

test('sketch-local library copy overrides the shared library at runtime and in manifests', () => {
  const fx = makeFixture();
  try {
    const sketch = createSketch(fx.root, { title: 'Local Lib Copy', date: new Date(2026, 11, 24) });
    const id = sketch.meta.id;
    saveSketchMeta(fx.root, id, { libraries: ['easing'] });
    createSketchFile(fx.root, id, { name: 'easing.js', content: 'const Easing = { local: true };\n' });

    const html = buildRuntimePreviewHtml(fx.root, id);
    const srcs = [...html.matchAll(/<script src="([^"]+)"[^>]*><\/script>/g)].map((m) => m[1]);
    assert.deepEqual(srcs, ['libs/p5.js', `sketches/${id}/easing.js`, `sketches/${id}/sketch.js`]);
    assert.equal(html.includes('libs/easing.js'), false);

    const devEntry = buildManifest(fx.root, { mode: 'dev' }).sketches.find((s) => s.id === id);
    assert.deepEqual(devEntry.localLibraries, []);
    assert.deepEqual(devEntry.files, ['sketch.js', 'easing.js']);

    saveSketchMeta(fx.root, id, { public: true });
    const pubEntry = buildManifest(fx.root, { mode: 'public' }).sketches.find((s) => s.id === id);
    assert.deepEqual(pubEntry.localLibraries, []);
    assert.equal(pubEntry.files.includes('easing.js'), true);
  } finally {
    fx.cleanup();
  }
});

test('library updates support explicit minor / major bumps and version history', () => {
  const fx = makeFixture();
  try {
    const added = addLocalLibrary(fx.root, 'Bump Lib.js', Buffer.from('class BumpLib { v = 1; }\n'));
    assert.equal(added.entry.version, '0.1.0');
    const minor = addLocalLibrary(fx.root, 'Bump Lib.js', Buffer.from('class BumpLib { v = 2; }\n'), 'minor');
    assert.equal(minor.entry.version, '0.2.0');
    const major = addLocalLibrary(fx.root, 'Bump Lib.js', Buffer.from('class BumpLib { v = 3; }\n'), 'major');
    assert.equal(major.entry.version, '1.0.0');
    assert.equal(readRegistry(fx.root).libraries.find((l) => l.id === 'bump-lib').version, '1.0.0');
    assert.equal(
      fs.readFileSync(path.join(fx.root, 'libs', 'history', 'bump-lib', '0.1.0.js'), 'utf8'),
      'class BumpLib { v = 1; }\n',
    );
    assert.equal(
      fs.readFileSync(path.join(fx.root, 'libs', 'history', 'bump-lib', '0.2.0.js'), 'utf8'),
      'class BumpLib { v = 2; }\n',
    );
    assert.equal(
      fs.readFileSync(path.join(fx.root, 'libs', 'history', 'bump-lib', '1.0.0.js'), 'utf8'),
      'class BumpLib { v = 3; }\n',
    );
    expectStoreError(
      () => addLocalLibrary(fx.root, 'Bump Lib.js', Buffer.from('class BumpLib { v = 4; }\n'), 'nope'),
      'BAD_BUMP',
    );
    // Same content keeps the explicit version unchanged regardless of bump argument.
    const same = addLocalLibrary(fx.root, 'Bump Lib.js', Buffer.from('class BumpLib { v = 3; }\n'), 'major');
    assert.equal(same.changed, false);
    assert.equal(same.entry.version, '1.0.0');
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
    assert.equal(added.entry.version, '0.1.0');
    assert.equal(added.changed, true);
    assert.deepEqual(added.source, { sketchId: sourceId, file: 'helpers.js' });
    assert.equal(fs.readFileSync(path.join(fx.root, 'libs', 'helpers.js'), 'utf8'), 'class Helpers { v = 1; }\n');
    assert.equal(readRegistry(fx.root).libraries.filter((l) => l.id === 'helpers').length, 1);

    // Editing the sketch tab and adding it again updates the registered library content.
    saveSketchFile(fx.root, sourceId, 'helpers.js', 'class Helpers { v = 2; }\n');
    const updated = addLibraryFromSketch(fx.root, sourceId, 'helpers.js');
    assert.equal(updated.updated, true);
    assert.equal(updated.changed, true);
    assert.equal(updated.entry.version, '0.1.1');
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

test('manifest exposes enabled local library sources without builtin p5 or remote URLs', () => {
  const fx = makeFixture();
  try {
    const sketch = createSketch(fx.root, { title: 'Lib Manifest', date: new Date(2026, 11, 24) });
    saveSketchMeta(fx.root, sketch.meta.id, { public: true });
    addLocalLibrary(fx.root, 'My Lib.js', Buffer.from('class MyLib {}\n'));
    addRemoteLibrary(fx.root, 'https://cdn.example.com/remote.js');
    saveSketchMeta(fx.root, sketch.meta.id, { libraries: ['easing', 'my-lib', 'remote'] });
    const entry = buildManifest(fx.root, { mode: 'public' }).sketches.find((s) => s.id === sketch.meta.id);
    assert.deepEqual(entry.localLibraries, [
      { name: 'easing.js', src: 'libs/easing.js', version: '0.1.0' },
      { name: 'my_lib.js', src: 'libs/my_lib.js', version: '0.1.0' },
    ]);
    assert.equal(JSON.stringify(entry.localLibraries).includes('p5'), false);
    const draft = createSketch(fx.root, { title: 'Draft Libs', date: new Date(2026, 11, 25) });
    saveSketchMeta(fx.root, draft.meta.id, { libraries: ['easing'] });
    const devEntry = buildManifest(fx.root, { mode: 'dev' }).sketches.find((s) => s.id === draft.meta.id);
    assert.deepEqual(devEntry.localLibraries, [{ name: 'easing.js', src: 'libs/easing.js', version: '0.1.0' }]);
    assert.equal(JSON.stringify(buildManifest(fx.root, { mode: 'public' })).includes(draft.meta.id), false);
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

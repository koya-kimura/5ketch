import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isSketchId,
  isCodeFileName,
  isLibId,
  isLibFileName,
  isLibVersion,
  isLibBumpType,
  normalizeLibVersion,
  bumpLibVersion,
  bumpLibPatchVersion,
  INITIAL_LIB_VERSION,
  isAssetName,
  isAssetDirName,
  isAllowedAssetName,
  isDateString,
  sanitizeAssetName,
  sanitizeAssetDirName,
  parseAssetRelPath,
  assetParent,
  assetBaseName,
  sanitizeCodeFileName,
  sanitizeLibFileName,
  sanitizeLibraryId,
  slugify,
  makeSketchId,
  normalizeMeta,
  normalizeRegistry,
  findLibraryByFileName,
  localLibraryFileName,
  localLibraryMatchesFile,
  libraryNameFromUrl,
} from '../shared/validate.mjs';
import { localLibrarySources, runtimeLibs, runtimeScriptPlan, renderRuntimeHtml } from '../shared/runtime.mjs';

test('id and file name validators reject traversal and malformed names', () => {
  assert.equal(isSketchId('2026-12-24-lattice'), true);
  assert.equal(isSketchId('ab'), true);
  assert.equal(isSketchId('a'), false);
  assert.equal(isSketchId('../evil'), false);
  assert.equal(isSketchId('2026-12-24-Lattice'), false);
  assert.equal(isSketchId('2026-12-24-a/b'), false);
  assert.equal(isSketchId('2026-12-24-a\\b'), false);
  assert.equal(isSketchId('_template'), false);
  assert.equal(isSketchId('2026-12-24-lattice\n'), false);
  assert.equal(isSketchId(null), false);

  assert.equal(isCodeFileName('sketch.js'), true);
  assert.equal(isCodeFileName('boid-2.js'), true);
  assert.equal(isCodeFileName('a.b.js'), true);
  assert.equal(isCodeFileName('script.js'), true);
  assert.equal(isCodeFileName('../evil.js'), false);
  assert.equal(isCodeFileName('sub/evil.js'), false);
  assert.equal(isCodeFileName('.js'), false);
  assert.equal(isCodeFileName('noext'), false);
  assert.equal(isCodeFileName('upper.JS'), false);

  assert.equal(isLibId('p5-sound'), true);
  assert.equal(isLibId('P5'), false);
  assert.equal(isLibId('x'), true);
  assert.equal(isLibFileName('p5.sound.min.js'), true);
  assert.equal(isLibFileName('../x.js'), false);
  assert.equal(isLibFileName('x.txt'), false);
  assert.equal(isAssetName('photo_1.png'), true);
  assert.equal(isAssetName('../photo.png'), false);
  assert.equal(isAssetName('photo 1.png'), false);
  assert.equal(isAssetDirName('images'), true);
  assert.equal(isAssetDirName('my_fonts-2'), true);
  assert.equal(isAssetDirName('My Images'), false);
  assert.equal(isAssetDirName('img.v2'), false);
  assert.equal(isAssetDirName('../x'), false);
  assert.equal(isAssetDirName('a/b'), false);
  assert.equal(isAssetDirName(''), false);
  assert.equal(isAllowedAssetName('photo.png'), true);
  assert.equal(isAllowedAssetName('font.woff2'), true);
  assert.equal(isAllowedAssetName('notes.html'), false);
  assert.equal(isAllowedAssetName('script.js'), false);
  assert.equal(isAllowedAssetName('noext'), false);

  assert.deepEqual(parseAssetRelPath('assets/images/foo.png'), ['images', 'foo.png']);
  assert.deepEqual(parseAssetRelPath('images\\ui\\arrow.svg'), ['images', 'ui', 'arrow.svg']);
  assert.deepEqual(parseAssetRelPath('/assets/fonts/a.ttf'), ['fonts', 'a.ttf']);
  for (const bad of ['', '../x.png', 'assets/../x.png', 'images//a.png', 'images/./a.png', 'images/a b.png', 'a/'.repeat(9) + 'b.png']) {
    assert.equal(parseAssetRelPath(bad), null, bad);
  }
  assert.equal(assetParent('images/ui/a.png'), 'images/ui');
  assert.equal(assetParent('a.png'), '');
  assert.equal(assetBaseName('images/ui/a.png'), 'a.png');
});

test('asset / code / library names are sanitized into URL-safe names', () => {
  assert.equal(sanitizeAssetName('My Photo (1).PNG'), 'My_Photo_1.png');
  assert.equal(sanitizeAssetName('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeAssetName('photos/背景 画像.JPG'), 'file.jpg');
  assert.equal(sanitizeAssetName('a\\b\\noise map.webp'), 'noise_map.webp');
  assert.equal(sanitizeAssetDirName('My Images'), 'My_Images');
  assert.equal(sanitizeAssetDirName('../x'), 'x');
  assert.equal(sanitizeAssetDirName('日本語'), 'folder');
  assert.equal(sanitizeAssetDirName('images.v2'), 'images_v2');
  assert.equal(sanitizeCodeFileName('My Class.js'), 'My_Class.js');
  assert.equal(sanitizeCodeFileName('data.json.js'), 'data_json.js');
  assert.equal(sanitizeCodeFileName('noext'), 'noext.js');
  assert.equal(sanitizeCodeFileName('../../evil.js'), 'evil.js');
  assert.equal(sanitizeLibFileName('p5.sound.min.js'), 'p5.sound.min.js');
  assert.equal(sanitizeLibFileName('../../evil.js'), 'evil.js');
  assert.equal(sanitizeLibFileName('My Lib'), 'my_lib.js');
  assert.equal(sanitizeLibFileName('Easing.JS'), 'easing.js');
  assert.equal(sanitizeLibFileName('Cycle.js'), 'cycle.js');
  assert.equal(sanitizeLibraryId('Easing.js', new Set()), 'easing');
  assert.equal(sanitizeLibraryId('Easing.js', new Set(['easing'])), 'easing-2');
  assert.equal(sanitizeLibraryId('p5.sound.min.js', new Set()), 'p5-sound-min');
  assert.equal(sanitizeLibraryId('123', new Set()), '123');
  assert.equal(slugify('Hello World!'), 'hello-world');
  assert.equal(slugify('日本語タイトル'), 'sketch');
  assert.equal(makeSketchId('My Work', new Set(), new Date(2026, 11, 24)), '2026-12-24-my-work');
  assert.equal(
    makeSketchId('My Work', new Set(['2026-12-24-my-work']), new Date(2026, 11, 24)),
    '2026-12-24-my-work-2',
  );
  assert.equal(isDateString('2026-12-24'), true);
  assert.equal(isDateString('2026-02-30'), false);
});

test('normalizeMeta coerces untrusted metadata safely', () => {
  const meta = normalizeMeta(
    {
      title: '  My Sketch  ',
      createdAt: 'not-a-date',
      tags: ['#Grid', 'grid', ' gen ', '', 123, 'x'.repeat(40)],
      license: 'NOT-A-LICENSE',
      public: 'false',
      showCode: 0,
      libraries: ['easing', 'bad id!', 'easing', '../x'],
      files: ['sketch.js', '../evil.js', 'sketch.js', 'helper.js'],
    },
    { id: '2026-12-24-my-sketch', date: new Date(2026, 11, 24) },
  );
  assert.equal(meta.id, '2026-12-24-my-sketch');
  assert.equal(meta.title, 'My Sketch');
  assert.equal(meta.createdAt, '2026-12-24');
  assert.deepEqual(meta.tags, ['Grid', 'gen', 'x'.repeat(24)]);
  assert.equal(meta.license, 'ARR');
  assert.equal(meta.public, false); // the string "false" must not become true
  assert.equal(meta.showCode, true); // non-boolean is ignored; showCode defaults to true
  assert.equal('pinned' in meta, false); // removed concept: unknown fields are ignored
  assert.equal(normalizeMeta({ showCode: false }, { id: 'ab' }).showCode, false);
  assert.deepEqual(meta.libraries, ['easing']);
  assert.deepEqual(meta.files, ['sketch.js', 'helper.js']);

  const kept = normalizeMeta({ public: true }, {
    id: 'ab',
    existing: normalizeMeta({ title: 'Old', license: 'MIT', public: false, files: ['main.js'] }, { id: 'ab' }),
  });
  assert.equal(kept.title, 'Old');
  assert.equal(kept.license, 'MIT');
  assert.equal(kept.public, true);
  assert.deepEqual(kept.files, ['main.js']);
  assert.equal(normalizeMeta({ files: [] }, { id: 'ab' }).files[0], 'sketch.js');
});

test('library versions are MAJOR.MINOR.PATCH with 0.1.0 initial fallback and patch bumps', () => {
  assert.equal(INITIAL_LIB_VERSION, '0.1.0');
  for (const ok of ['0.1.0', '1.0.0', '1.11.13', '10.20.30']) assert.equal(isLibVersion(ok), true);
  for (const bad of ['v1.0.0', '1.0', '1.0.0.0', '01.0.0', '1.0.0-beta', '', null, 123]) {
    assert.equal(isLibVersion(bad), false);
  }
  assert.equal(normalizeLibVersion('1.2.3'), '1.2.3');
  assert.equal(normalizeLibVersion('local'), '0.1.0');
  assert.equal(normalizeLibVersion(undefined), '0.1.0');
  assert.equal(bumpLibPatchVersion('0.1.0'), '0.1.1');
  assert.equal(bumpLibPatchVersion('1.2.9'), '1.2.10');
  assert.equal(bumpLibPatchVersion('local'), '0.1.1');
  assert.equal(bumpLibVersion('0.1.0', 'patch'), '0.1.1');
  assert.equal(bumpLibVersion('0.1.0', 'minor'), '0.2.0');
  assert.equal(bumpLibVersion('0.1.0', 'major'), '1.0.0');
  assert.equal(bumpLibVersion('1.2.3', 'minor'), '1.3.0');
  assert.equal(bumpLibVersion('1.2.3', 'major'), '2.0.0');
  assert.equal(bumpLibVersion('1.2.3', 'other'), '1.2.4');
  assert.equal(isLibBumpType('patch'), true);
  assert.equal(isLibBumpType('minor'), true);
  assert.equal(isLibBumpType('major'), true);
  assert.equal(isLibBumpType('nope'), false);
});

test('normalizeRegistry keeps p5 first/builtin and validates entries', () => {
  const registry = normalizeRegistry({
    libraries: [
      { id: 'easing', name: 'Easing', src: 'libs/easing.js', version: '1.2.3' },
      { id: 'bad', name: 'Bad', src: 'libs/../evil.js' },
      { id: 'remote', name: 'Remote', url: 'https://example.com/lib.js', version: '2.0.0' },
      { id: 'remote-bad', name: 'Bad', url: 'javascript:alert(1)' },
      { id: 'p5', name: 'p5.js', url: 'https://cdn.example.com/p5.js', builtin: false },
      { id: 'easing', name: 'Dup', src: 'libs/easing.js' },
    ],
  });
  assert.deepEqual(
    registry.libraries.map((entry) => [entry.id, entry.builtin, entry.src || entry.url]),
    [
      ['p5', true, 'libs/p5.min.js'],
      ['easing', false, 'libs/easing.js'],
      ['remote', false, 'https://example.com/lib.js'],
    ],
  );
  assert.equal(registry.libraries[1].version, '1.2.3');
  assert.equal(registry.libraries[2].version, '2.0.0');
  assert.equal(libraryNameFromUrl('https://cdn.example.com/a/b/p5.sound.min.js?x=1'), 'p5.sound.min.js');
  assert.equal(findLibraryByFileName(registry.libraries, 'EASING.JS')?.id, 'easing');
  assert.equal(findLibraryByFileName(registry.libraries, 'Remote')?.id, 'remote');
  assert.equal(findLibraryByFileName(registry.libraries, 'missing.js'), null);
});

test('local library tab naming/matching is lowercase and override plan uses the sketch copy', () => {
  const entry = { id: 'easing', name: 'easing.js', src: 'libs/easing.js', builtin: false };
  assert.equal(localLibraryFileName(entry), 'easing.js');
  assert.equal(localLibraryMatchesFile(entry, 'Easing.js'), true);
  assert.equal(localLibraryMatchesFile(entry, 'other.js'), false);
  assert.equal(
    localLibraryFileName({ id: 'p5-sound', name: 'p5.sound.js', src: 'libs/p5.sound.min.js', builtin: false }),
    'p5.sound.js',
  );
  const registry = normalizeRegistry({
    libraries: [
      { id: 'p5', name: 'p5.js', src: 'libs/p5.min.js', builtin: true },
      { id: 'easing', name: 'easing.js', src: 'libs/easing.js', version: '0.1.0' },
    ],
  });
  const plan = runtimeScriptPlan(registry, {
    id: '2026-12-24-test',
    libraries: ['easing'],
    files: ['sketch.js', 'Easing.js'],
  });
  assert.deepEqual(
    plan.libraries.map((lib) => lib.src),
    ['libs/p5.min.js', 'sketches/2026-12-24-test/Easing.js'],
  );
  assert.deepEqual(plan.files, ['sketch.js']);
});

test('runtime keeps p5 -> enabled libs -> tabs order and escapes attributes', () => {
  const registry = normalizeRegistry({
    libraries: [
      { id: 'p5', name: 'p5.js', src: 'libs/p5.min.js', builtin: true },
      { id: 'p5-sound', name: 'p5.sound.js', src: 'libs/p5.sound.min.js' },
      { id: 'easing', name: 'easing.js', src: 'libs/easing.js' },
      { id: 'remote', name: 'Remote', url: 'https://example.com/lib.js?a=1&b=2' },
    ],
  });
  const libs = runtimeLibs(registry, ['remote', 'easing']); // intentionally not in registry order
  assert.deepEqual(
    libs.map((lib) => lib.src),
    ['libs/p5.min.js', 'libs/easing.js', 'https://example.com/lib.js?a=1&b=2'],
  );
  assert.deepEqual(localLibrarySources(libs), [{ name: 'easing.js', src: 'libs/easing.js', version: '0.1.0' }]);
  const html = renderRuntimeHtml({
    id: '2026-12-24-test',
    title: '<My "Sketch">',
    libraries: libs,
    files: ['sketch.js', 'helper.js'],
  });
  assert.equal(html.includes('<base href="../../">'), true);
  assert.equal(html.includes('5ketch:console'), false);
  assert.equal(
    renderRuntimeHtml({ id: '2026-12-24-test', title: 'x', libraries: libs, files: ['sketch.js'], consoleBridge: true }).includes(
      '5ketch:console',
    ),
    true,
  );
  assert.equal(html.includes('<title>&lt;My &quot;Sketch&quot;&gt;</title>'), true);
  assert.equal(html.includes('src="https://example.com/lib.js?a=1&amp;b=2"'), true);
  const order = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(order, [
    'libs/p5.min.js',
    'libs/easing.js',
    'https://example.com/lib.js?a=1&amp;b=2',
    'sketches/2026-12-24-test/sketch.js',
    'sketches/2026-12-24-test/helper.js',
  ]);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BOIDS_PARAMS } from '../src/app/gallery-boids.ts';
import {
  GALLERY_PARAMS_STORAGE_KEY,
  GALLERY_PARAM_DEFS,
  formatGalleryParam,
  loadGalleryParams,
  normalizeGalleryParams,
  saveGalleryParams,
} from '../src/app/gallery-params.ts';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    dump() {
      return Object.fromEntries(data);
    },
  };
}

test('gallery param defs cover every BoidsParams key with ordered IDs matching storage', () => {
  const keys = GALLERY_PARAM_DEFS.map((def) => def.key);
  assert.deepEqual(new Set(keys), new Set(Object.keys(DEFAULT_BOIDS_PARAMS)));
  assert.equal(GALLERY_PARAMS_STORAGE_KEY, '5ketch.galleryParams');
  assert.equal(formatGalleryParam(GALLERY_PARAM_DEFS[0], 160), '160');
  assert.equal(formatGalleryParam(GALLERY_PARAM_DEFS.find((d) => d.key === 'boundaryRadius'), 1.12), '1.12');
});

test('normalizeGalleryParams clamps out-of-range values and ignores invalid entries', () => {
  const params = normalizeGalleryParams(
    {
      maxSpeed: 999999,
      size: -5,
      maxForce: 'bad',
      boundaryRadius: null,
      separationWeight: 2.34567,
    },
    DEFAULT_BOIDS_PARAMS,
  );
  assert.equal(params.maxSpeed, 600);
  assert.equal(params.size, 20);
  assert.equal(params.maxForce, DEFAULT_BOIDS_PARAMS.maxForce);
  assert.equal(params.boundaryRadius, DEFAULT_BOIDS_PARAMS.boundaryRadius);
  assert.equal(params.separationWeight, 2.3457);
  assert.deepEqual(normalizeGalleryParams(null, DEFAULT_BOIDS_PARAMS), DEFAULT_BOIDS_PARAMS);
  assert.deepEqual(normalizeGalleryParams('nope', DEFAULT_BOIDS_PARAMS), DEFAULT_BOIDS_PARAMS);
  assert.deepEqual(normalizeGalleryParams([], DEFAULT_BOIDS_PARAMS), DEFAULT_BOIDS_PARAMS);
});

test('loadGalleryParams restores saved values with defaults for invalid JSON or storage errors', () => {
  const storage = memoryStorage({
    [GALLERY_PARAMS_STORAGE_KEY]: JSON.stringify({ maxSpeed: 180, size: 90 }),
  });
  const loaded = loadGalleryParams(DEFAULT_BOIDS_PARAMS, storage);
  assert.equal(loaded.maxSpeed, 180);
  assert.equal(loaded.size, 90);
  assert.equal(loaded.maxForce, DEFAULT_BOIDS_PARAMS.maxForce);

  assert.deepEqual(
    loadGalleryParams(DEFAULT_BOIDS_PARAMS, memoryStorage({ [GALLERY_PARAMS_STORAGE_KEY]: '{oops' })),
    DEFAULT_BOIDS_PARAMS,
  );
  assert.deepEqual(loadGalleryParams(DEFAULT_BOIDS_PARAMS, memoryStorage()), DEFAULT_BOIDS_PARAMS);
  assert.deepEqual(loadGalleryParams(DEFAULT_BOIDS_PARAMS, null), DEFAULT_BOIDS_PARAMS);
  assert.deepEqual(
    loadGalleryParams(DEFAULT_BOIDS_PARAMS, {
      getItem() {
        throw new Error('denied');
      },
      setItem() {},
    }),
    DEFAULT_BOIDS_PARAMS,
  );
});

test('saveGalleryParams writes JSON and reports failures without throwing', () => {
  const storage = memoryStorage();
  const params = { ...DEFAULT_BOIDS_PARAMS, maxSpeed: 210, size: 85 };
  assert.equal(saveGalleryParams(params, storage), true);
  assert.deepEqual(JSON.parse(storage.dump()[GALLERY_PARAMS_STORAGE_KEY]), params);
  // Loading the saved snapshot returns valid parameter values.
  assert.equal(loadGalleryParams(DEFAULT_BOIDS_PARAMS, storage).maxSpeed, 210);
  assert.equal(loadGalleryParams(DEFAULT_BOIDS_PARAMS, storage).size, 85);

  assert.equal(saveGalleryParams(params, null), false);
  assert.equal(
    saveGalleryParams(params, {
      getItem() {
        return null;
      },
      setItem() {
        throw new Error('quota');
      },
    }),
    false,
  );
});

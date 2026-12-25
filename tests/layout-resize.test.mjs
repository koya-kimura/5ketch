import test from 'node:test';
import assert from 'node:assert/strict';
import { clampRatio, loadStoredRatio, storeRatio } from '../src/local/layout-resize.ts';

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

test('clampRatio constrains values to the allowed range', () => {
  assert.equal(clampRatio(0.5, 0.2, 0.8), 0.5);
  assert.equal(clampRatio(0.05, 0.2, 0.8), 0.2);
  assert.equal(clampRatio(0.95, 0.2, 0.8), 0.8);
});

test('loadStoredRatio parses finite values, clamps them, and falls back on missing/invalid data', () => {
  const storage = memoryStorage({
    stored: '0.65',
    high: '9',
    low: '-2',
    nan: 'nope',
  });
  assert.equal(loadStoredRatio('stored', 0.5, 0.2, 0.8, storage), 0.65);
  assert.equal(loadStoredRatio('high', 0.5, 0.2, 0.8, storage), 0.8);
  assert.equal(loadStoredRatio('low', 0.5, 0.2, 0.8, storage), 0.2);
  assert.equal(loadStoredRatio('nan', 0.5, 0.2, 0.8, storage), 0.5);
  assert.equal(loadStoredRatio('missing', 0.5, 0.2, 0.8, storage), 0.5);
  assert.equal(loadStoredRatio('stored', 0.5, 0.2, 0.8, null), 0.5);
  assert.equal(loadStoredRatio('stored', 0.5, 0.2, 0.8, undefined), 0.5);
  assert.equal(
    loadStoredRatio(
      'stored',
      0.5,
      0.2,
      0.8,
      {
        getItem() {
          throw new Error('denied');
        },
        setItem() {},
      },
    ),
    0.5,
  );
});

test('storeRatio writes ratios with four decimal places and ignores storage failures', () => {
  const storage = memoryStorage();
  storeRatio('ratio', 0.25, storage);
  assert.equal(storage.dump().ratio, '0.2500');
  storeRatio('ratio', 0.5, null);
  assert.equal(
    storeRatio('x', 0.5, {
      getItem() {
        return null;
      },
      setItem() {
        throw new Error('quota');
      },
    }),
    undefined,
  );
});

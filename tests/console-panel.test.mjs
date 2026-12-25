import test from 'node:test';
import assert from 'node:assert/strict';
import { parseConsoleMessage } from '../src/local/console-bridge.ts';

test('parseConsoleMessage accepts bridge console levels and defaults unknown levels to log', () => {
  assert.deepEqual(parseConsoleMessage({ type: '5ketch:console', level: 'warn', text: 'careful' }), {
    level: 'warn',
    text: 'careful',
  });
  assert.deepEqual(parseConsoleMessage({ type: '5ketch:console', level: 'clear', text: '' }), {
    level: 'clear',
    text: '',
  });
  assert.deepEqual(parseConsoleMessage({ type: '5ketch:console', level: 'table', text: 'x' }), {
    level: 'log',
    text: 'x',
  });
  assert.deepEqual(parseConsoleMessage({ type: '5ketch:console', text: 'x' }), {
    level: 'log',
    text: 'x',
  });
});

test('parseConsoleMessage ignores unrelated or malformed messages', () => {
  assert.equal(parseConsoleMessage(null), null);
  assert.equal(parseConsoleMessage(undefined), null);
  assert.equal(parseConsoleMessage('5ketch:console'), null);
  assert.equal(parseConsoleMessage({ type: '5ketch:capture-shortcut' }), null);
  assert.equal(parseConsoleMessage({ type: '5ketch:console', level: 'log', text: 123 }), null);
  assert.equal(parseConsoleMessage({ type: '5ketch:console', level: 'log' }), null);
});

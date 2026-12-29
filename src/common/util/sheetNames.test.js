import assert from 'node:assert/strict';
import test from 'node:test';

import { sheetNames } from './sheetNames.js';

test('device names with their cards become valid, distinct worksheet names', () => {
  const names = sheetNames([
    'Anarchist:in 2 · Ping an Tschugger',
    'Anarchist:in 2 · Ping an Tschuggerinnen',
    'Stops',
    'stops',
    'History',
    "'A/B'?",
    '',
  ]);
  assert.deepEqual(names, [
    'Anarchist-in 2 · Ping an Tschug',
    'Anarchist-in 2 · Ping an Ts (2)',
    'Stops',
    'stops (2)',
    'History (2)',
    "A-B'-",
    'Sheet',
  ]);
  names.forEach((name) => assert.ok(name.length <= 31));
});

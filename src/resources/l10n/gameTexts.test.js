import assert from 'node:assert/strict';
import test from 'node:test';
import de from './de.json' with { type: 'json' };
import en from './en.json' with { type: 'json' };

const gameKeys = (texts) =>
  Object.keys(texts)
    .filter((key) => key.startsWith('game'))
    .sort();

test('every game text exists in German and English', () => {
  assert.deepEqual(gameKeys(de), gameKeys(en));
});

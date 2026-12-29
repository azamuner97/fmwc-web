import assert from 'node:assert/strict';
import test from 'node:test';
import { topmostClick } from './topmostClick.js';

test('a tap acts only on the topmost of the layers under it', () => {
  const order = ['server', 'cluster', 'ring'];
  const under = { dot: ['server', 'cluster', 'ring'], edge: ['ring'] };
  const map = {
    getLayer: (id) => order.includes(id),
    queryRenderedFeatures: (point, { layers }) =>
      order
        .filter((id) => layers.includes(id) && under[point].includes(id))
        .map((id) => ({ layer: { id } })),
  };
  const acted = [];
  const clicks = ['ring', 'cluster', 'server', 'removed'].map((id) =>
    topmostClick(map, id, () => acted.push(id)),
  );
  const tap = (point) => {
    const event = { point };
    clicks.forEach(({ listener }) => listener(event));
    return acted.splice(0);
  };
  assert.deepEqual(tap('dot'), ['server']);
  assert.deepEqual(tap('edge'), ['ring']);
  clicks[2].release();
  assert.deepEqual(tap('dot'), ['cluster']);
  clicks.forEach(({ release }) => release());
});

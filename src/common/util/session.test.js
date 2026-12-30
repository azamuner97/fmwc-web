import assert from 'node:assert/strict';
import test from 'node:test';
import { readSession } from './session.js';

const answer = (status, body) => ({
  request: async () => new Response(body === undefined ? null : JSON.stringify(body), { status }),
});

test('only the server can say that nobody is signed in', async () => {
  assert.deepEqual(await readSession(answer(200, { id: 5 })), { id: 5 });
  assert.equal(await readSession(answer(404)), null);
  assert.equal(await readSession(answer(401)), null);
  await assert.rejects(readSession(answer(502)));
  await assert.rejects(
    readSession({
      request: async () => {
        throw new TypeError('Failed to fetch');
      },
    }),
    TypeError,
  );
});

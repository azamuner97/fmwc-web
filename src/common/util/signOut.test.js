import assert from 'node:assert/strict';
import test from 'node:test';
import { createSignOut } from './signOut.js';

const user = { id: 5, name: 'Anna', attributes: { notificationTokens: 'other,phone', x: 1 } };

const setup = ({
  session = user,
  pushToken = 'phone',
  loginToken = null,
  putStatus = 200,
  offline = false,
} = {}) => {
  const calls = [];
  let current = session;
  const signOut = createSignOut({
    request: async (url, { method = 'GET', body } = {}) => {
      calls.push(`${method} ${url}`);
      if (offline) throw new TypeError('Failed to fetch');
      if (method === 'PUT') {
        calls.push(JSON.parse(body).attributes);
        return new Response(null, { status: putStatus });
      }
      if (method === 'DELETE') return new Response(null, { status: 204 });
      if (url.includes('?token=')) current = url.endsWith('=good') ? user : null;
      return current ? Response.json(current) : new Response(null, { status: 404 });
    },
    getPushToken: () => pushToken,
    clearPushToken: () => calls.push('clear'),
    getLoginToken: async () => loginToken,
    postMessage: (message) => calls.push(message),
  });
  return { signOut, calls };
};

test('the push token leaves the account before the session ends', async () => {
  const { signOut, calls } = setup();
  assert.equal(await signOut(), true);
  assert.deepEqual(calls, [
    'GET /api/session',
    'PUT /api/users/5',
    { notificationTokens: 'other', x: 1 },
    'clear',
    'DELETE /api/session',
    'logout',
  ]);
});

test('a browser without a push token only ends the session', async () => {
  const { signOut, calls } = setup({ pushToken: null });
  assert.equal(await signOut(), true);
  assert.deepEqual(calls, ['DELETE /api/session', 'logout']);
});

test('without a session the stored login token still removes the push token', async () => {
  const { signOut, calls } = setup({ session: null, loginToken: 'good' });
  assert.equal(await signOut(), true);
  assert.ok(calls.includes('PUT /api/users/5'));
  const expired = setup({ session: null, loginToken: 'bad' });
  assert.equal(await expired.signOut(), false, 'the old account keeps the push token');
  assert.equal(expired.calls.at(-1), 'logout');
});

test('a push token that stays is reported, and the sign-out goes on', async () => {
  const { signOut, calls } = setup({ putStatus: 500 });
  assert.equal(await signOut(), false);
  assert.ok(!calls.includes('clear'));
  assert.deepEqual(calls.slice(-2), ['DELETE /api/session', 'logout']);
});

test('without a connection the person stays signed in', async () => {
  const { signOut, calls } = setup({ offline: true });
  await assert.rejects(signOut(), TypeError);
  assert.ok(!calls.includes('logout'));
});

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptance,
  appOffer,
  askInvitation,
  inviteCode,
  passwordProblem,
  refusedCode,
} from './invite.js';
import en from '../resources/l10n/en.json' with { type: 'json' };

const ask = (response) => askInvitation('check', { code: 'abc' }, response);
const refuse = (status, body) => async () => new Response(body, { status });

test('the code is what follows the # of the address', () => {
  assert.equal(inviteCode('#aB3_-x'), 'aB3_-x');
  assert.equal(inviteCode(''), '');
  assert.equal(inviteCode('#'), '');
});

test('a phone outside the app is offered the app, and nothing else is', () => {
  const code = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const open = `ch.fangmiwetchasch.app://invite#${code}`;
  const attributes = { appUrlIos: 'https://ios.example', appUrlAndroid: 'https://android.example' };
  const phones = {
    iphone: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)' },
    ipad: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 },
    android: { userAgent: 'Mozilla/5.0 (Linux; Android 16; Pixel 9)', maxTouchPoints: 5 },
  };
  const offer = (navigator, changes) =>
    appOffer(changes?.code ?? code, { native: false, navigator, attributes, ...changes });

  assert.deepEqual(offer(phones.iphone), { open, install: 'https://ios.example' });
  assert.deepEqual(offer(phones.ipad), { open, install: 'https://ios.example' });
  assert.deepEqual(offer(phones.android), { open, install: 'https://android.example' });
  assert.deepEqual(
    offer(phones.android, { attributes: { appUrlIos: 'https://ios.example' } }),
    { open, install: null },
    'without an address for this system there is nothing to install',
  );
  for (const computer of [
    { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 },
    { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', maxTouchPoints: 10 },
  ]) {
    assert.equal(offer(computer), null);
  }
  assert.equal(offer(phones.iphone, { native: {} }), null, 'in the app the page stays as it is');
  for (const wrong of ['', 'ABC', `${code}A`, code.replace('A', '1'), `${code.slice(1)}/`]) {
    assert.equal(offer(phones.iphone, { code: wrong }), null, wrong);
  }
});

test('the code goes to the server in the body, never in the address', async () => {
  const { value } = await askInvitation('check', { code: 'abc' }, async (url, init) => {
    assert.equal(url, '/api/game-invitations/check');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), { code: 'abc' });
    return Response.json({ kind: 'account' });
  });
  assert.deepEqual(value, { kind: 'account' });
});

test('every refusal has its own text in the right place', async () => {
  const fields = {
    invalid: undefined,
    expired: undefined,
    used: undefined,
    nameTaken: 'name',
    nameInvalid: 'name',
    passwordInvalid: 'password',
  };
  const keys = new Set();
  for (const [code, field] of Object.entries(fields)) {
    const { problem } = await ask(refuse(409, JSON.stringify({ code })));
    assert.equal(problem.field, field, code);
    assert.ok(en[problem.key], code);
    keys.add(problem.key);
  }
  assert.equal(keys.size, 6);
  assert.equal(refusedCode.key, 'gameInviteInvalid');
});

test('trouble on the way does not blame the code', async () => {
  const offline = async () => {
    throw new TypeError('Failed to fetch');
  };
  for (const response of [offline, refuse(502, '<html>'), refuse(429, '<html>')]) {
    const { problem } = await ask(response);
    assert.equal(problem.field, 'form');
    assert.ok(en[problem.key]);
  }
});

test('a new account needs a name, a password code does not', () => {
  const entered = { code: 'abc', name: ' Anna ', password: 'long enough' };
  assert.deepEqual(acceptance('account', entered), { ...entered, name: 'Anna' });
  assert.deepEqual(acceptance('password', entered), { code: 'abc', password: 'long enough' });
  assert.equal(passwordProblem('1234567').field, 'password');
  assert.equal(passwordProblem('12345678'), null);
});

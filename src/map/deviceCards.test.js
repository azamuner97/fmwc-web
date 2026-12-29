import assert from 'node:assert/strict';
import test from 'node:test';

import { cardText, cardViewer, deviceCard, deviceLabel } from './deviceCards.js';
import { gameTranslator } from '../game/gameText.js';
import de from '../resources/l10n/de.json' with { type: 'json' };
import en from '../resources/l10n/en.json' with { type: 'json' };

const marker = (role, number = 1, extra = {}) => ({
  traccarToolRole: role,
  traccarToolRoleNumber: number,
  traccarToolGameSessionId: 3,
  ...extra,
});
const mirror = (role, label) => ({
  ...marker(role, 1, { traccarToolMirror: true }),
  ...(label === undefined ? {} : { traccarToolMirrorAudienceLabel: label }),
});
const device = (id, attributes, name = `Device ${id}`) => ({ id, name, attributes });

const player = device(11, marker('player'));
const supporter = device(21, marker('supporter', 2));
const hunter = device(31, marker('hunter'));
const playerCopy = device(12, mirror('player', 'Tschugger'), 'Anarchist:in 1');
const hunterCopy = device(32, mirror('hunter', 'Anarchist:in 2'), 'Tschugger 1');
const all = [player, supporter, hunter, playerCopy, hunterCopy];

const user = { id: 5, attributes: {} };
const administrator = { id: 1, administrator: true, attributes: {} };
// The game store of the signed-in account.
const game = (role, trackerId) => ({
  key: '5',
  membership: 'member',
  status: {
    gameSessionId: 3,
    memberId: 101,
    role,
    number: 1,
    ...(trackerId ? { trackerId } : {}),
  },
});
const cards = (viewerUser, viewerGame, devices = all) => {
  const viewer = cardViewer(viewerUser, viewerGame);
  return devices.map((item) => deviceCard(item, viewer)?.card ?? null);
};

test('a player, a supporter and a hunter see their own tracker as Server', () => {
  assert.deepEqual(cards(user, game('player', 11)), ['server', 'live', 'live', 'ping', 'ping']);
  assert.deepEqual(cards(user, game('supporter', 21)), ['live', 'server', 'live', 'ping', 'ping']);
  assert.deepEqual(cards(user, game('hunter', 31)), ['live', 'live', 'server', 'ping', 'ping']);
});

test('a spectator has no tracker of their own', () => {
  assert.deepEqual(cards(user, game('spectator')), ['live', 'live', 'live', 'ping', 'ping']);
});

test('an administrator reads the audience of every copy', () => {
  const viewer = cardViewer(administrator, { key: null, membership: 'unknown', status: null });
  assert.deepEqual(
    all.map((item) => deviceCard(item, viewer)),
    [
      { card: 'live' },
      { card: 'live' },
      { card: 'live' },
      { card: 'pingTo', values: { audience: 'Tschugger' } },
      { card: 'pingTo', values: { audience: 'Anarchist:in 2' } },
    ],
  );
  assert.deepEqual(deviceCard(device(13, mirror('player')), viewer), { card: 'ping' });
  assert.deepEqual(deviceCard(device(13, mirror('player', '')), viewer), { card: 'ping' });
});

test('a member never reads the audience', () => {
  assert.deepEqual(deviceCard(playerCopy, cardViewer(user, game('hunter', 31))), { card: 'ping' });
});

test('without the status no tracker is called real-time, so the own one never is', () => {
  const unknown = [null, null, null, 'ping', 'ping'];
  assert.deepEqual(cards(user, { key: '5', membership: 'unknown', status: null }), unknown);
  assert.deepEqual(cards(user, { key: null, membership: 'unknown', status: null }), unknown);
  assert.deepEqual(cards(user, { ...game('player', 11), key: '6' }), unknown, 'another account');
});

test('an account without membership has no own tracker', () => {
  assert.deepEqual(cards(user, { key: '5', membership: 'none', status: null }), [
    'live',
    'live',
    'live',
    'ping',
    'ping',
  ]);
});

test('devices without markers or of another session carry no card', () => {
  const others = [
    device(41, {}),
    device(42, { traccarToolRole: 'player', traccarToolRoleNumber: 1 }),
    device(43, { traccarToolGameSessionId: 3 }),
    device(44, { ...marker('player'), traccarToolGameSessionId: 0 }),
  ];
  assert.deepEqual(cards(user, game('player', 41), others), [null, null, null, null]);
  assert.deepEqual(cards(administrator, {}, others), [null, null, null, null]);
  const earlier = [
    device(11, marker('player', 1, { traccarToolGameSessionId: 2 })),
    device(12, { ...mirror('player'), traccarToolGameSessionId: '2' }),
  ];
  assert.deepEqual(cards(user, game('player', 11), earlier), [null, null]);
  assert.deepEqual(cards(administrator, {}, earlier), ['live', 'ping']);
});

test('plain text names the card after the name, in English and German', () => {
  const groups = { hunter: 'Tschugger' };
  const t = gameTranslator((key) => en[key] ?? key, groups);
  const tDe = gameTranslator((key) => de[key] ?? key, groups);
  const operator = cardViewer(administrator, {});
  assert.equal(deviceLabel(t, playerCopy, operator), 'Anarchist:in 1 · Ping to Tschugger');
  assert.equal(deviceLabel(tDe, playerCopy, operator), 'Anarchist:in 1 · Ping an Tschugger');
  assert.equal(deviceLabel(tDe, player, operator), 'Device 11 · Echtzeit');
  assert.equal(
    deviceLabel(tDe, player, cardViewer(user, game('player', 11))),
    'Device 11 · Server',
  );
  assert.equal(deviceLabel(t, device(41, {}, 'Car'), operator), 'Car');
  assert.equal(deviceLabel(t, { id: 'all', name: 'All' }, operator), 'All');
  assert.equal(deviceLabel(t, undefined, operator), '');
  assert.equal(cardText(t, null), '');
});

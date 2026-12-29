import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  durationLabel,
  gameGroups,
  gameTranslator,
  groupPlural,
  liveShareReason,
  memberLabel,
  nameWithGroup,
  refusalText,
  roleText,
  serverText,
} from './gameText.js';
import {
  GAME_INVALIDATIONS,
  JOKER_REQUESTS,
  JOKER_TYPES,
  availableDurations,
  breakView,
  canCancelRequest,
  fakeStillAllowed,
  connectionState,
  fakePingNumbers,
  breakRequest,
  fakeRequest,
  fakeUseAvailability,
  effectiveDuration,
  fillText,
  formatCountdown,
  gameAccountKey,
  gameMemberKey,
  gameMembership,
  gameMembershipKnown,
  holdsJokers,
  hunterProximityListView,
  hunterProximityRequest,
  hunterProximityView,
  inventoryByType,
  isGameInvalidation,
  heldJokerTypes,
  jokerAvailability,
  jokerDurationText,
  listenGameSync,
  localDateTimeInput,
  ownFakeRunTokens,
  participantOverviewView,
  participantsView,
  plannedBreaksView,
  remainingMs,
  requestGameSync,
  requestedDuration,
  requestState,
  readsJokers,
  reservationsView,
  runningFakeChoice,
  selectGameMembership,
  selectedRunningFakeChoice,
  serverClock,
  sortedRequests,
  speedhuntActions,
  speedhuntPoolView,
  timetableSlotsView,
  timetableView,
  validGameJokers,
  validGameStatus,
  withPlannedBreaks,
} from './gameView.js';

const user = (extra = {}) => ({ id: 7, attributes: {}, ...extra });
// The computed status of /api/game-status; it names the account's membership.
const gameStatus = (role, changes = {}) => ({
  gameSessionId: 3,
  memberId: 40,
  role,
  number: 1,
  displayName: 'Member',
  running: true,
  timetableRunning: true,
  serverTime: '2026-11-09T12:00:00Z',
  hash: '0123456789abcdef0123456789abcdef',
  status: {},
  ...changes,
});

const at = (iso) => Date.parse(iso);

test('the catch roster sorts each group by name and reads only explicit player and supporter status', () => {
  const anna = { memberId: 11, number: 1, name: 'Anna', role: 'player', caught: true };
  const ben = { memberId: 12, number: 1, name: 'Ben', role: 'supporter', caught: false };
  const cleo = { memberId: 13, number: 2, name: 'Cleo', role: 'player', caught: false };
  const dana = { memberId: 14, number: 2, name: 'Dana', role: 'supporter', caught: true };
  const status = {
    participantOverview: [
      cleo,
      dana,
      { memberId: 15, name: 'Hunter', role: 'hunter', caught: false },
      { memberId: 16, name: 'Unknown', role: 'player' },
      anna,
      ben,
      { deviceId: 17, name: 'Device only', role: 'player', caught: false },
    ],
  };

  assert.deepEqual(participantOverviewView(status), [ben, cleo, anna, dana]);
  const returned = { ...anna, caught: false };
  status.participantOverview[4] = returned;
  assert.deepEqual(participantOverviewView(status), [returned, ben, cleo, dana]);
  assert.deepEqual(participantOverviewView({ participants: [ben] }), []);
  assert.deepEqual(participantOverviewView({ participantOverview: [] }), []);
});

test('live shares always show a reason and retain the geofence cause', () => {
  const t = (key) => key;
  assert.equal(liveShareReason(t, { source: 'geofence' }), 'gameLiveShareGeofence');
  assert.equal(
    liveShareReason(t, { source: 'geofence', reason: 'Public transport' }),
    'gameLiveShareGeofence · Public transport',
  );
  assert.equal(
    liveShareReason(t, { source: 'manual', reason: '  Public transport  ' }),
    'Public transport',
  );
  assert.equal(liveShareReason(t, { source: 'manual', reason: ' ' }), 'gameLiveShareManual');
  assert.equal(liveShareReason(t, { source: 'speedhunt' }), 'gameLiveShareSpeedhunt');
  assert.equal(liveShareReason(t, {}), 'gameLiveShareNoReason');
});

test('membership comes only from the computed status; players and supporters hold jokers', () => {
  const game = { key: '7', status: gameStatus('player', { number: 2 }) };
  assert.deepEqual(gameMembership(user(), game), {
    userId: 7,
    gameSessionId: 3,
    memberId: 40,
    role: 'player',
    number: 2,
  });
  assert.deepEqual(
    selectGameMembership({ session: { user: user() }, game }),
    gameMembership(user(), game),
  );
  assert.equal(gameMembership(user({ administrator: true }), game), null, 'administrators');
  assert.equal(gameMembership(user({ id: 8 }), game), null, 'another account');
  assert.equal(gameMembership(user(), { key: '7', status: null }), null, 'no membership');
  assert.equal(gameMembership(null, game), null);
  for (const changes of [{ role: 'operator' }, { memberId: 0 }, { gameSessionId: null }]) {
    assert.equal(gameMembership(user(), { key: '7', status: gameStatus('player', changes) }), null);
  }
  assert.deepEqual(['player', 'supporter', 'hunter', 'spectator'].map(holdsJokers), [
    true,
    true,
    false,
    false,
  ]);
});

test('the account key names every signed-in account except administrators', () => {
  assert.equal(gameAccountKey(user()), '7');
  assert.notEqual(gameAccountKey(user()), gameAccountKey(user({ id: 8 })));
  assert.equal(gameAccountKey(user({ administrator: true })), null);
  assert.equal(gameAccountKey(null), null);
  assert.equal(gameAccountKey(user({ id: 0 })), null);
});

test('the member key identifies session, member and role', () => {
  const key = gameMemberKey(gameStatus('player'));
  assert.equal(key, gameMemberKey({ gameSessionId: 3, memberId: 40, role: 'player' }));
  assert.notEqual(key, gameMemberKey(gameStatus('supporter')));
  assert.notEqual(key, gameMemberKey(gameStatus('player', { memberId: 41 })));
  assert.notEqual(key, gameMemberKey(gameStatus('player', { gameSessionId: 4 })));
  assert.equal(gameMemberKey(null), null);
  assert.equal(gameMemberKey(gameStatus('operator')), null);
});

test('game invalidations and reconnects ask for a sync', () => {
  assert.ok(isGameInvalidation(['devices', 'game-jokers']));
  assert.ok(isGameInvalidation(['game-status']));
  assert.ok(isGameInvalidation(['game-timetable']));
  assert.ok(isGameInvalidation(['game-speedhunt-history']));
  assert.ok(isGameInvalidation(['game-transport']));
  assert.ok(isGameInvalidation(['game-sent']));
  assert.ok(!GAME_INVALIDATIONS.includes('game-sent'), 'it does not reload the rest of the game');
  assert.ok(!isGameInvalidation(['game-notifications', 'game-proximity']));
  assert.ok(!isGameInvalidation(undefined));
  const calls = [];
  const unsubscribe = listenGameSync((resources) => calls.push(resources));
  requestGameSync(['game-status']);
  requestGameSync();
  unsubscribe();
  requestGameSync();
  assert.deepEqual(calls, [['game-status'], undefined]);
});

test('a slow answer does not move the clock, a changed device clock does', () => {
  const server = at('2026-11-09T12:00:00Z');
  const answer = (sent, received, known) =>
    serverClock(new Date(server + sent).toISOString(), server + sent, server + received, known);
  const good = answer(0, 200);
  assert.deepEqual(good, { offsetMs: -100, errorMs: 100 });
  // The answer was on its way for 70 s, or was read when the phone woke up.
  assert.equal(answer(10000, 80000, good), good);
  assert.equal(answer(10000, 310000, good), good);
  // Without anything better, the middle is wrong by half of the time at most.
  assert.deepEqual(answer(0, 70000), { offsetMs: -35000, errorMs: 35000 });
  assert.deepEqual(answer(80000, 80100, answer(0, 70000)), { offsetMs: -50, errorMs: 50 });
  // The device's clock was set an hour ahead, or runs a little faster.
  const text = new Date(server).toISOString();
  const ahead = server + 3600000;
  assert.deepEqual(serverClock(text, ahead, ahead + 2000, good), {
    offsetMs: -3601000,
    errorMs: 1000,
  });
  assert.equal(serverClock(text, server + 500, server + 520, good).offsetMs, -510);
  assert.equal(serverClock('nonsense', 0, 0, good), good);
});

test('countdowns use the server clock and absolute deadlines', () => {
  // The server is 30 s ahead of this device.
  const deviceNow = at('2026-11-09T12:00:00Z');
  const { offsetMs: offset } = serverClock('2026-11-09T12:00:30Z', deviceNow, deviceNow);
  assert.equal(offset, 30000);
  assert.equal(serverClock('nonsense', 0, 0).offsetMs, 0);
  assert.equal(remainingMs('2026-11-09T12:10:30Z', offset, deviceNow), 600000);
  assert.equal(remainingMs('2026-11-09T11:00:00Z', offset, deviceNow), 0);
  assert.equal(remainingMs(null, offset, deviceNow), null);
  assert.equal(formatCountdown(600000), '10:00');
  assert.equal(formatCountdown(3725000), '1:02:05');
  assert.equal(formatCountdown(1), '0:01');
});

test('a break past its deadline shows as ending until the Tool ends it', () => {
  const published = {
    active: true,
    startedAt: '2026-11-09T12:00:00Z',
    endsAt: '2026-11-09T12:15:00Z',
  };
  const active = breakView(published, 0, at('2026-11-09T12:05:00Z'));
  assert.equal(active.state, 'active');
  assert.equal(active.remainingMs, 600000);
  assert.equal(breakView(published, 0, at('2026-11-09T12:15:00Z')).state, 'ending');
  // The server's clock decides: 5 minutes behind on this device is still past the deadline there.
  assert.equal(breakView(published, 300000, at('2026-11-09T12:12:00Z')).state, 'ending');
  assert.equal(breakView({ active: false }, 0).state, 'none');
  assert.equal(breakView(undefined, 0).state, 'none');
});

test('connection states distinguish disconnected, stopped and running', () => {
  assert.equal(connectionState({ socket: false, loaded: true, running: true }), 'disconnected');
  assert.equal(connectionState({ socket: true, loaded: false }), 'loading');
  assert.equal(connectionState({ socket: true, loaded: false, error: 'x' }), 'error');
  assert.equal(connectionState({ socket: true, loaded: true, running: false }), 'stopped');
  assert.equal(connectionState({ socket: null, loaded: true, running: true }), 'running');
});

test('inventories default to zero and ignore unknown types and bad numbers', () => {
  const inventory = inventoryByType({
    inventories: [
      { type: 'hunterPositions', granted: 2, used: 3, reserved: 0, available: 0, overAllocated: 1 },
      { type: 'break', granted: 1, used: 0, reserved: 1, available: -4, overAllocated: 0 },
      { type: 'unknown', granted: 9 },
    ],
  });
  assert.deepEqual(inventory.hunterPositions, {
    granted: 2,
    used: 3,
    reserved: 0,
    available: 0,
    overAllocated: 1,
  });
  assert.equal(inventory.break.available, 0);
  assert.equal(inventory.fakePing.granted, 0);
  assert.equal(inventory.fakeTimetable, undefined, 'one fake-ping joker');
  assert.equal(inventory.unknown, undefined);
});

test('reservations: cancel held plans and armed fakes through delivery', () => {
  const view = reservationsView(
    {
      reservations: [
        {
          id: 1,
          type: 'fakePing',
          requestId: 40,
          status: 'reserved',
          armed: false,
          use: 'speedhunt',
          fake: { latitude: 47, longitude: 8, pingNumber: 3, bound: false },
        },
        {
          id: 2,
          type: 'fakePing',
          use: 'timetable',
          status: 'reserved',
          armed: true,
          fake: {
            entryId: 40,
            scheduledAt: '2026-11-09T12:00:50Z',
            latitude: 47.1,
            longitude: 8.5,
            bound: false,
          },
        },
        {
          id: 3,
          type: 'fakePing',
          use: 'timetable',
          status: 'reserved',
          armed: true,
          fake: {
            entryId: 41,
            scheduledAt: '2026-11-09T12:30:00Z',
            latitude: 47.2,
            longitude: 8.6,
            bound: false,
          },
        },
        {
          id: 4,
          type: 'fakePing',
          use: 'runningSpeedhunt',
          status: 'reserved',
          armed: true,
          fake: { latitude: 47, longitude: 8, pingNumber: 2, bound: false },
        },
        {
          id: 5,
          type: 'fakePing',
          use: 'speedhunt',
          status: 'consumed',
          armed: false,
          fake: { latitude: 47, longitude: 8, pingNumber: 1, bound: true },
        },
        { id: 'x', type: 'fakePing' },
        { id: 6, type: 'fakeTimetable', armed: true, fake: { entryId: 42 } },
      ],
    },
    new Set([40]),
    ownFakeRunTokens({
      fakes: [
        { reservationId: 4, use: 'runningSpeedhunt', runToken: 'a'.repeat(32) },
        { reservationId: 2, use: 'timetable' },
        { reservationId: 7, runToken: 'bad' },
      ],
    }),
  );
  assert.deepEqual(
    view.map((item) => [item.id, item.kind, item.cancellable]),
    [
      [2, 'armed', true],
      [3, 'armed', true],
      [4, 'armed', true],
      [1, 'held', true],
      [5, 'bound', false],
    ],
  );
  assert.equal(view[0].latitude, 47.1);
  assert.equal(view[0].reservationId, 2);
  assert.equal(view[2].runToken, 'a'.repeat(32), 'the run token comes from the status');
  assert.equal(view[0].runToken, null);
  assert.equal(view[4].pingNumber, 1);
  assert.deepEqual(
    view.map((item) => item.use),
    ['timetable', 'timetable', 'runningSpeedhunt', 'speedhunt', 'speedhunt'],
    'the use comes from the server',
  );
});

test('requests: newest first, approval state and own cancellation', () => {
  const requests = sortedRequests([
    { id: 3, status: 'pending', approvalRequired: true, requesterMemberId: 40 },
    { id: 5, status: 'succeeded', requesterMemberId: 40 },
    { id: 'bad' },
  ]);
  // The server decides whether a request in progress can still be cancelled (409 when a Tool carries it out).
  assert.ok(canCancelRequest({ id: 6, status: 'approved', requesterMemberId: 40 }, 40));
  assert.ok(canCancelRequest({ id: 7, status: 'executing', requesterMemberId: 40 }, 40));
  assert.ok(!canCancelRequest({ id: 7, status: 'executing', requesterMemberId: 41 }, 40));
  for (const status of ['failed', 'rejected', 'cancelled', 'expired']) {
    assert.ok(!canCancelRequest({ id: 8, status, requesterMemberId: 40 }, 40), status);
  }
  assert.deepEqual(
    requests.map((item) => item.id),
    [5, 3],
  );
  assert.equal(requestState(requests[1]), 'awaitingApproval');
  assert.equal(requestState({ status: 'pending' }), 'pending');
  assert.ok(canCancelRequest(requests[1], 40));
  assert.ok(!canCancelRequest(requests[1], 41));
  assert.ok(!canCancelRequest(requests[1], null));
  assert.ok(!canCancelRequest(requests[0], 40));
});

test('joker availability never depends on whom a speedhunt targets', () => {
  const inventory = inventoryByType({
    inventories: [
      { type: 'hunterPositions', available: 1 },
      { type: 'break', available: 1 },
    ],
  });
  const base = { inventory, requests: [], status: {}, running: true, offsetMs: 0, now: 0 };
  assert.deepEqual(jokerAvailability('break', base), {
    enabled: true,
    reason: null,
    now: { enabled: true, reason: null },
  });
  assert.equal(jokerAvailability('break', { ...base, running: false }).reason, 'stopped');
  assert.equal(
    jokerAvailability('break', {
      ...base,
      requests: [{ type: 'jokerBreak', status: 'pending' }],
    }).reason,
    'open',
  );
  // During a speedhunt a break can still be planned; only one that starts now waits.
  const duringSpeedhunt = jokerAvailability('break', {
    ...base,
    status: { speedhunt: { active: true } },
  });
  assert.ok(duringSpeedhunt.enabled);
  assert.equal(duringSpeedhunt.now.reason, 'speedhunt');
  // Only the anonymous status counts: the same for every participant, target or not.
  assert.equal(
    jokerAvailability('hunterPositions', { ...base, status: { speedhunt: { active: true } } })
      .enabled,
    true,
  );
  assert.equal(
    jokerAvailability('break', {
      ...base,
      now: at('2026-11-09T12:05:00Z'),
      status: { break: { active: true, endsAt: '2026-11-09T12:15:00Z' } },
    }).now.reason,
    'onBreak',
  );
  assert.equal(
    jokerAvailability('hunterPositions', {
      ...base,
      inventory: inventoryByType({ inventories: [] }),
    }).reason,
    'none',
  );
});

test('planned breaks: from the status and open requests, cancellable while held or armed', () => {
  const now = at('2026-11-09T12:00:00Z');
  const status = {
    plannedBreaks: [
      {
        breakId: 1,
        reservationId: 21,
        startsAt: '2026-11-09T13:00:00Z',
        state: 'planned',
        plannedBy: 'participant',
      },
      {
        breakId: 3,
        reservationId: 23,
        startsAt: '2026-11-09T11:55:00Z',
        state: 'waiting',
        plannedBy: 'participant',
      },
      {
        breakId: 4,
        reservationId: null,
        startsAt: '2026-11-09T14:00:00Z',
        state: 'planned',
        plannedBy: 'operator',
      },
      { breakId: 5, startsAt: '2026-11-09T15:00:00Z', state: 'active' },
      { breakId: 6, startsAt: 'bad', state: 'planned' },
    ],
  };
  const requests = [
    {
      id: 9,
      type: 'jokerBreak',
      status: 'pending',
      parameters: { startsAt: '2026-11-09T12:30:00Z' },
    },
    { id: 10, type: 'jokerBreak', status: 'pending', parameters: {} },
    {
      id: 11,
      type: 'jokerBreak',
      status: 'succeeded',
      parameters: { startsAt: '2026-11-09T12:40:00Z' },
    },
    {
      id: 12,
      type: 'jokerFakePing',
      status: 'pending',
      parameters: { startsAt: '2026-11-09T12:45:00Z' },
    },
  ];
  const view = plannedBreaksView(status, requests, 0, now, new Set([9]));
  assert.deepEqual(
    view.map((item) => [item.id, item.kind, item.due, item.cancellable]),
    [
      ['break:3', 'armed', true, true],
      ['request:9', 'held', false, true],
      ['break:1', 'armed', false, true],
      ['break:4', 'armed', false, false],
    ],
  );
  assert.equal(view[2].reservationId, 21);
  assert.equal(view[1].requestId, 9);
  assert.equal(view[2].remainingMs, 3600000);
  assert.equal(
    plannedBreaksView(
      { plannedBreaks: [{ ...status.plannedBreaks[0], state: 'waiting' }] },
      [],
      0,
      now,
    )[0].due,
    true,
    'a waiting break starts as soon as possible',
  );
  assert.deepEqual(plannedBreaksView({}, [], 0, now), []);
  assert.deepEqual(breakRequest({ when: 'now' }), { type: 'jokerBreak' });
  const later = breakRequest({ when: 'later', time: localDateTimeInput(now + 3600000) });
  assert.equal(later.type, 'jokerBreak');
  assert.equal(Date.parse(later.parameters.startsAt), now + 3600000);
  assert.equal(breakRequest({ when: 'later', time: '' }), null);
  assert.equal(breakRequest({ when: 'later', time: 'soon' }), null);
  assert.match(localDateTimeInput(now), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
});

test('the panel lists only jokers the member was ever given', () => {
  const inventory = inventoryByType({
    inventories: [
      { type: 'hunterPositions', granted: 0, used: 0, reserved: 0, available: 0 },
      { type: 'groupHunterPing', granted: 1, used: 0, reserved: 1, available: 0 },
      { type: 'break', durationSeconds: 600, granted: 1, used: 1, reserved: 0, available: 0 },
      { type: 'fakePing', granted: 2, used: 0, reserved: 0, available: 2 },
    ],
  });
  assert.deepEqual(heldJokerTypes(inventory), ['groupHunterPing', 'break', 'fakePing']);
  assert.deepEqual(heldJokerTypes(inventoryByType(null)), []);
});

test('a group hunter ping needs a joker, the running game and no open request; nobody caught uses jokers', () => {
  const base = {
    inventory: inventoryByType({
      inventories: [
        { type: 'groupHunterPing', available: 1 },
        { type: 'hunterPositions', available: 1 },
      ],
    }),
    requests: [{ type: 'jokerHunterPositions', status: 'pending' }],
    status: { break: { active: true, endsAt: '2026-11-09T12:15:00Z' } },
    running: true,
    offsetMs: 0,
    now: at('2026-11-09T12:00:00Z'),
  };
  // The other joker's request and an own break do not block it.
  assert.deepEqual(jokerAvailability('groupHunterPing', base), { enabled: true, reason: null });
  const open = [{ type: 'jokerGroupHunterPing', status: 'approved' }];
  assert.equal(jokerAvailability('groupHunterPing', { ...base, requests: open }).reason, 'open');
  assert.equal(jokerAvailability('groupHunterPing', { ...base, running: false }).reason, 'stopped');
  assert.equal(jokerAvailability('groupHunterPing', { ...base, caught: true }).reason, 'caught');
  assert.equal(
    jokerAvailability('hunterPositions', { ...base, requests: [], caught: true }).reason,
    'caught',
  );
});

test('reservations show the start of a break a request still holds, and that a planned one is due', () => {
  const now = at('2026-11-09T12:00:00Z');
  const reservations = reservationsView({
    reservations: [
      { id: 1, type: 'break', requestId: 9, armed: false, durationSeconds: 600 },
      {
        id: 2,
        type: 'break',
        armed: true,
        durationSeconds: 600,
        plannedBreak: { startsAt: '2026-11-09T11:59:00Z', durationSeconds: 1200 },
      },
      { id: 3, type: 'break', requestId: 10, armed: false, durationSeconds: 600 },
      { id: 4, type: 'fakePing', requestId: 9, armed: false },
    ],
  });
  const plans = plannedBreaksView(
    {
      plannedBreaks: [
        {
          breakId: 5,
          reservationId: 2,
          startsAt: '2026-11-09T11:59:00Z',
          durationSeconds: 1200,
          state: 'waiting',
        },
      ],
    },
    [
      {
        id: 9,
        type: 'jokerBreak',
        status: 'pending',
        parameters: { startsAt: '2026-11-09T13:00:00Z', durationSeconds: 600 },
      },
      { id: 10, type: 'jokerBreak', status: 'pending', parameters: {} },
    ],
    0,
    now,
    new Set([9]),
  );
  assert.deepEqual(
    withPlannedBreaks(reservations, plans)
      .sort((a, b) => a.id - b.id)
      .map((item) => [item.id, item.startsAt, item.due, item.durationSeconds, item.cancellable]),
    [
      [1, '2026-11-09T13:00:00Z', false, 600, true],
      [2, '2026-11-09T11:59:00Z', true, 1200, true],
      [3, null, undefined, 600, false],
      [4, null, undefined, null, false],
    ],
  );
});

test('every joker has its texts in English and German with the same placeholders', () => {
  const [en, de] = ['en', 'de'].map((name) =>
    JSON.parse(readFileSync(new URL(`../resources/l10n/${name}.json`, import.meta.url), 'utf8')),
  );
  const capital = (value) => value[0].toUpperCase() + value.slice(1);
  const keys = [
    ...JOKER_TYPES.map((type) => `gameJoker${capital(type)}`),
    ...Object.values(JOKER_REQUESTS).map((type) => `gameRequestType${capital(type)}`),
    'gameJokerAvailable',
    'gameJokerReserved',
    'gameJokerUsed',
    'gameJokerHunterPositionsHint',
    'gameJokerGroupHunterPingOwnHint',
    'gameJokerGroupHunterPingBothHint',
  ];
  const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).map((item) => item.toLowerCase());
  for (const key of keys) {
    assert.ok(en[key] && de[key], key);
    assert.deepEqual(placeholders(en[key]).sort(), placeholders(de[key]).sort(), key);
  }
});

test('durations: whole minutes, seconds under a minute, else m:ss', () => {
  const written = (seconds) => {
    const text = jokerDurationText(seconds);
    return text ? [text.key, ...Object.values(text.values)] : null;
  };
  assert.deepEqual(written(1200), ['gameDurationMinutes', 20]);
  assert.deepEqual(written(60), ['gameDurationMinutes', 1]);
  assert.deepEqual(written(86400), ['gameDurationMinutes', 1440]);
  assert.deepEqual(written(1), ['gameDurationSeconds', 1]);
  assert.deepEqual(written(45), ['gameDurationSeconds', 45]);
  assert.deepEqual(written(59), ['gameDurationSeconds', 59]);
  assert.deepEqual(written(90), ['gameDurationMinSec', '1:30']);
  assert.deepEqual(written(61), ['gameDurationMinSec', '1:01']);
  assert.deepEqual(written(3661), ['gameDurationMinSec', '61:01']);
  for (const bad of [0, -60, null, undefined, 'x', 86401, 1.5]) assert.equal(written(bad), null);
});

test('duration labels exist in English and German with the same placeholders', () => {
  const locale = (name) =>
    JSON.parse(readFileSync(new URL(`../resources/l10n/${name}.json`, import.meta.url), 'utf8'));
  const en = locale('en');
  const de = locale('de');
  const label = (texts) => gameTranslator((key) => texts[key] ?? key);
  assert.equal(durationLabel(label(en), 1200), '20 min');
  assert.equal(durationLabel(label(en), 45), '45 s');
  assert.equal(durationLabel(label(en), 90), '1:30 min');
  assert.equal(durationLabel(label(de), 90), '1:30 Min.');
  assert.equal(durationLabel(label(en), 0), '');
  for (const key of ['gameDurationMinutes', 'gameDurationSeconds', 'gameDurationMinSec']) {
    assert.match(de[key], /\{\w+\}/);
    assert.equal(de[key].match(/\{\w+\}/)[0], en[key].match(/\{\w+\}/)[0]);
  }
});

test('timed jokers come as one inventory item per duration, totalled and sorted', () => {
  const inventory = inventoryByType({
    inventories: [
      { type: 'break', durationSeconds: 1200, granted: 2, used: 0, reserved: 0, available: 2 },
      { type: 'break', durationSeconds: 600, granted: 1, used: 1, reserved: 0, available: 0 },
      { type: 'break', durationSeconds: 1800, granted: 1, used: 0, reserved: 1, available: 0 },
      { type: 'hunterProximity', durationSeconds: null, granted: 0, available: 0 },
      { type: 'hunterPositions', durationSeconds: null, granted: 1, available: 1 },
    ],
  });
  assert.deepEqual(
    inventory.break.durations.map((item) => [item.durationSeconds, item.available]),
    [
      [600, 0],
      [1200, 2],
      [1800, 0],
    ],
  );
  assert.equal(inventory.break.granted, 4);
  assert.equal(inventory.break.available, 2);
  assert.equal(inventory.break.reserved, 1);
  assert.equal(inventory.break.used, 1);
  assert.deepEqual(availableDurations(inventory.break), [1200]);
  assert.deepEqual(
    availableDurations({
      durations: [
        { durationSeconds: 300, available: 0 },
        { durationSeconds: 600, available: 1 },
      ],
    }),
    [600],
    'a duration without an available joker is not offered',
  );
  // The empty item of a timed joker adds no duration; untimed jokers have none.
  assert.deepEqual(inventory.hunterProximity.durations, []);
  assert.equal(inventory.hunterProximity.available, 0);
  assert.equal(inventory.hunterPositions.available, 1);
  assert.equal(inventory.hunterPositions.durations, undefined);
  assert.deepEqual(availableDurations(inventoryByType(null).break), []);
  const many = inventoryByType({
    inventories: [
      { type: 'hunterProximity', durationSeconds: 900, available: 1 },
      { type: 'hunterProximity', durationSeconds: 300, available: 3 },
    ],
  });
  assert.deepEqual(availableDurations(many.hunterProximity), [300, 900]);
  assert.equal(many.hunterProximity.available, 4);
});

test('a duration is sent only when the member chose one of several', () => {
  assert.equal(requestedDuration([], 600), null);
  assert.equal(requestedDuration([600], 600), null, 'the server uses the only duration');
  assert.equal(requestedDuration([600, 1200], 1200), 1200);
  // A selection that has disappeared from the choices falls back to the first one.
  assert.equal(effectiveDuration([600, 1200], 1200), 1200);
  assert.equal(effectiveDuration([600, 1200], 900), 600);
  assert.equal(effectiveDuration([600, 1200], null), 600);
  assert.equal(effectiveDuration([], 600), null);
  assert.equal(requestedDuration([600, 1200], 900), 600, 'the stale choice is replaced');
  assert.equal(requestedDuration([600, 1200], null), 600);
  assert.deepEqual(breakRequest({ when: 'now', durationSeconds: 600 }), {
    type: 'jokerBreak',
    parameters: { durationSeconds: 600 },
  });
  assert.deepEqual(breakRequest({ when: 'now', durationSeconds: null }), { type: 'jokerBreak' });
  const later = breakRequest({
    when: 'later',
    time: localDateTimeInput(Date.parse('2026-11-09T12:00:00Z')),
    durationSeconds: 1200,
  });
  assert.equal(later.type, 'jokerBreak');
  assert.equal(later.parameters.durationSeconds, 1200);
  assert.equal(
    later.parameters.startsAt,
    new Date(localDateTimeInput(Date.parse('2026-11-09T12:00:00Z'))).toISOString(),
  );
  assert.deepEqual(Object.keys(later.parameters).sort(), ['durationSeconds', 'startsAt']);
  assert.deepEqual(hunterProximityRequest(), { type: 'jokerHunterProximity' });
  assert.deepEqual(hunterProximityRequest(900), {
    type: 'jokerHunterProximity',
    parameters: { durationSeconds: 900 },
  });
  assert.deepEqual(hunterProximityRequest(0), { type: 'jokerHunterProximity' });
});

test('reservations and planned breaks carry their duration', () => {
  const view = reservationsView({
    reservations: [
      {
        id: 1,
        type: 'break',
        armed: true,
        durationSeconds: 1200,
        plannedBreak: { startsAt: '2026-11-09T12:30:00Z' },
      },
      { id: 2, type: 'hunterProximity', requestId: 7, durationSeconds: 900 },
      { id: 3, type: 'hunterPositions', durationSeconds: null },
      {
        id: 4,
        type: 'break',
        armed: true,
        durationSeconds: 600,
        plannedBreak: { startsAt: '2026-11-09T14:30:00Z', durationSeconds: 1800 },
      },
    ],
  });
  assert.deepEqual(
    view.map((item) => [item.id, item.type, item.durationSeconds]),
    [
      [1, 'break', 1200],
      [4, 'break', 1800],
      [3, 'hunterPositions', null],
      [2, 'hunterProximity', 900],
    ],
  );
  const held = plannedBreaksView(
    {},
    [
      {
        id: 5,
        type: 'jokerBreak',
        status: 'pending',
        parameters: { startsAt: '2026-11-09T13:00:00Z', durationSeconds: 600 },
      },
    ],
    0,
    Date.parse('2026-11-09T12:00:00Z'),
  );
  assert.equal(held[0].durationSeconds, 600);
});

test('hunter proximity view: none, active, paused and ending', () => {
  const now = Date.parse('2026-12-09T14:00:00Z');
  assert.deepEqual(hunterProximityView(undefined, 0, now), { state: 'none' });
  assert.deepEqual(hunterProximityView({ active: false }, 0, now), { state: 'none' });
  const active = hunterProximityView(
    {
      active: true,
      startedAt: '2026-12-09T13:50:00Z',
      endsAt: '2026-12-09T14:10:00Z',
      radiusMeters: 150,
      watching: true,
    },
    0,
    now,
  );
  assert.equal(active.state, 'active');
  assert.equal(active.remainingMs, 600000);
  assert.equal(active.radiusMeters, 150);
  assert.equal(active.watching, true);
  assert.equal(active.pausedReason, null);
  const paused = hunterProximityView(
    {
      active: true,
      endsAt: '2026-12-09T14:10:00Z',
      radiusMeters: 150,
      watching: false,
      pausedReason: 'ownGps',
    },
    0,
    now,
  );
  assert.equal(paused.watching, false);
  assert.equal(paused.pausedReason, 'ownGps');
  assert.equal(
    hunterProximityView(
      { active: true, endsAt: '2026-12-09T14:10:00Z', watching: false, pausedReason: 'x' },
      0,
      now,
    ).pausedReason,
    null,
  );
  // Only an explicit true is watching.
  for (const watching of [undefined, null, 'true', 1]) {
    const view = hunterProximityView(
      { active: true, endsAt: '2026-12-09T14:10:00Z', watching, pausedReason: 'ownGps' },
      0,
      now,
    );
    assert.equal(view.watching, false);
    assert.equal(view.pausedReason, 'ownGps');
  }
  // Active without an end time stays active, without a countdown.
  const open = hunterProximityView({ active: true, watching: true, radiusMeters: 90 }, 0, now);
  assert.equal(open.state, 'active');
  assert.equal(open.endsAt, null);
  assert.equal(open.remainingMs, null);
  // Whose location is old: own, hunters or both; anything else counts as nobody's.
  for (const [outdated, expected] of [
    ['own', 'own'],
    ['hunters', 'hunters'],
    ['both', 'both'],
    ['all', null],
    [true, null],
    [undefined, null],
  ]) {
    const published = { active: true, watching: true, outdated };
    assert.equal(hunterProximityView(published, 0, now).outdated, expected);
    const [entry] = hunterProximityListView([{ memberId: 12, ...published }], 0, now);
    assert.equal(entry.outdated, expected);
  }
  // The server's clock ahead of the device ends it earlier.
  assert.equal(
    hunterProximityView(
      { active: true, endsAt: '2026-12-09T14:10:00Z', watching: true },
      600000,
      now,
    ).state,
    'ending',
  );
  const list = hunterProximityListView(
    [
      {
        memberId: 12,
        startedAt: '2026-12-09T13:55:00Z',
        endsAt: '2026-12-09T14:05:00Z',
        radiusMeters: 80,
        watching: false,
      },
      { memberId: 0, endsAt: '2026-12-09T14:05:00Z' },
      { memberId: 13, watching: true },
    ],
    0,
    now,
  );
  assert.deepEqual(
    list.map((item) => [item.memberId, item.state, item.radiusMeters, item.watching]),
    [
      [12, 'active', 80, false],
      [13, 'active', null, true],
    ],
  );
  assert.deepEqual(hunterProximityListView(undefined, 0, now), []);
});

test('hunter proximity joker availability: none, open request, already on, caught, stopped', () => {
  const inventory = inventoryByType({
    inventories: [{ type: 'hunterProximity', durationSeconds: 900, available: 1 }],
  });
  const base = { inventory, requests: [], status: {}, running: true, offsetMs: 0, now: 0 };
  assert.deepEqual(jokerAvailability('hunterProximity', base), { enabled: true, reason: null });
  assert.equal(jokerAvailability('hunterProximity', { ...base, running: false }).reason, 'stopped');
  assert.equal(
    jokerAvailability('hunterProximity', {
      ...base,
      requests: [{ type: 'jokerHunterProximity', status: 'approved' }],
    }).reason,
    'open',
  );
  assert.equal(
    jokerAvailability('hunterProximity', {
      ...base,
      inventory: inventoryByType({
        inventories: [{ type: 'hunterProximity', durationSeconds: null }],
      }),
    }).reason,
    'none',
  );
  assert.equal(jokerAvailability('hunterProximity', { ...base, caught: true }).reason, 'caught');
  assert.equal(
    jokerAvailability('hunterProximity', {
      ...base,
      status: { hunterProximity: { active: true, endsAt: '2026-12-09T14:10:00Z', watching: true } },
      now: Date.parse('2026-12-09T14:00:00Z'),
    }).reason,
    'hunterProximityActive',
  );
  // An inactive status or a break request does not block it.
  assert.ok(
    jokerAvailability('hunterProximity', {
      ...base,
      status: { hunterProximity: { active: false } },
      requests: [{ type: 'jokerBreak', status: 'pending' }],
    }).enabled,
  );
});

test('answers are validated and texts filled', () => {
  const valid = gameStatus('player', {
    running: false,
    status: { speedhunt: { active: false } },
  });
  assert.ok(validGameStatus(valid));
  for (const changes of [
    { serverTime: undefined },
    { gameSessionId: 0 },
    { memberId: null },
    { role: 'operator' },
    { hash: 'not-a-hash' },
    { status: null },
    { running: 'yes' },
    { timetableRunning: undefined },
  ]) {
    assert.ok(!validGameStatus({ ...valid, ...changes }));
  }
  assert.ok(validGameJokers({ inventories: [], reservations: [], timetableEntries: [] }));
  assert.ok(!validGameJokers({ inventories: [] }));
  assert.equal(fillText('{a} and {a} of {b}', { a: 1, b: 'x' }), '1 and 1 of x');
  assert.equal(fillText(undefined), '');
});

const hunterStatus = {
  participants: [
    {
      memberId: 11,
      number: 1,
      name: 'Anna',
      role: 'player',
      caught: false,
      speedhunt: { running: true, pings: 2, live: false, revision: 4 },
      break: { active: false },
    },
    {
      memberId: 12,
      number: 1,
      name: 'Ben',
      role: 'supporter',
      caught: false,
      speedhunt: {
        running: false,
        pings: 0,
        live: true,
        liveUntil: '2026-11-09T12:30:00Z',
        revision: 2,
      },
      break: { active: false },
    },
    {
      memberId: 13,
      number: 2,
      name: 'Cleo',
      role: 'player',
      caught: false,
      speedhunt: { revision: 1 },
      break: { active: true, startedAt: '2026-11-09T11:58:00Z', endsAt: '2026-11-09T12:20:00Z' },
    },
    {
      memberId: 14,
      number: 3,
      name: 'Dan',
      role: 'player',
      caught: true,
      speedhunt: { revision: 1 },
    },
    { deviceId: 15, name: 'Device only', role: 'player', caught: false },
  ],
};

test('hunters see every participant with the named speedhunt state and breaks', () => {
  const now = at('2026-11-09T12:00:00Z');
  const participants = participantsView(hunterStatus, 0, now);
  assert.deepEqual(
    participants.map((item) => [item.name, item.caught, item.break.state]),
    [
      ['Anna', false, 'none'],
      ['Ben', false, 'none'],
      ['Cleo', false, 'active'],
      ['Dan', true, 'none'],
    ],
  );
  assert.equal(participants[1].speedhunt.liveUntil, '2026-11-09T12:30:00Z');
  assert.deepEqual(
    participantsView({ speedhunt: { active: true } }, 0, now),
    [],
    'players get none',
  );
});

test('names repeat across groups: lists keep both members by ID and can show group and number', () => {
  const now = at('2026-11-09T12:00:00Z');
  const status = {
    participants: [
      { memberId: 22, name: 'Anna', role: 'supporter', number: 1, caught: false },
      { memberId: 21, name: 'Anna', role: 'player', number: 3, caught: false },
    ],
  };
  const participants = participantsView(status, 0, now);
  assert.deepEqual(
    participants.map((item) => [item.memberId, item.name, item.role, item.number]),
    [
      [21, 'Anna', 'player', 3],
      [22, 'Anna', 'supporter', 1],
    ],
  );
  const pings = [21, 22].map((memberId) => ({
    entryId: memberId,
    memberId,
    scheduledAt: '2026-11-09T12:05:00Z',
    state: 'scheduled',
  }));
  assert.deepEqual(
    timetableView(pings, { participants, offsetMs: 0, now }).map((item) => [
      item.memberId,
      item.name,
      item.role,
      item.number,
    ]),
    [
      [21, 'Anna', 'player', 3],
      [22, 'Anna', 'supporter', 1],
    ],
  );
  const texts = {
    gameParticipantPlayer: 'Player',
    gameParticipantSupporter: 'Supporter',
    gameParticipantHunter: 'Hunter',
    gameRoleHunters: 'hunters',
    gameRolePlayers: 'players',
    gameRoleSupporters: 'supporters',
    gameNameWithRole: '{name} ({role})',
    gameNowExposed: '{Hunters} see an approximate circle around you',
    gameParticipants: '{Players} and {supporters}',
  };
  const t = gameTranslator((key) => texts[key] ?? key);
  assert.equal(roleText(t, 'hunter'), 'Hunter');
  assert.equal(roleText(t, 'spectator'), '');
  assert.equal(memberLabel(t, 'player', 3), 'Player 3');
  assert.equal(nameWithGroup(t, 'Anna', 'supporter', 1), 'Anna (Supporter 1)');
  assert.equal(nameWithGroup(t, 'Anna', 'hunter'), 'Anna (Hunter)');
  assert.equal(nameWithGroup(t, 'Anna', undefined, 1), 'Anna');
  assert.equal(groupPlural(t, 'hunter'), 'hunters');
  assert.equal(t('gameNowExposed'), 'Hunters see an approximate circle around you');
  assert.equal(t('gameParticipants'), 'Players and supporters');

  // The session's group names replace the roles; a blank one does not.
  const named = gameTranslator((key) => texts[key] ?? key, {
    player: ' Anarchist:in ',
    supporter: '',
    hunter: 'Tschugger',
    spectator: 'x',
  });
  assert.deepEqual(named.groups, { hunter: 'Tschugger', player: 'Anarchist:in' });
  assert.equal(memberLabel(named, 'player', 3), 'Anarchist:in 3');
  assert.equal(nameWithGroup(named, 'Anna', 'player', 3), 'Anna (Anarchist:in 3)');
  assert.equal(nameWithGroup(named, 'Anna', 'supporter', 1), 'Anna (Supporter 1)');
  assert.equal(nameWithGroup(named, 'Hugo', 'hunter'), 'Hugo (Tschugger)');
  assert.equal(groupPlural(named, 'hunter'), 'Tschugger');
  assert.equal(named('gameNowExposed'), 'Tschugger see an approximate circle around you');
  assert.equal(named('gameParticipants'), 'Anarchist:in and supporters');
  // An explicit value wins over a group name.
  assert.equal(named('gameParticipants', { Players: 'Alle' }), 'Alle and supporters');
  assert.deepEqual(gameGroups(null), {});
});

test('hunter speedhunt controls offer static and timed live pings', () => {
  const [anna, ben, cleo, dan] = participantsView(hunterStatus, 0, at('2026-11-09T12:00:00Z'));
  const base = { requests: [], running: true, limits: { fixedLiveMinutes: 5 } };
  assert.deepEqual(speedhuntActions(anna, base), {
    speedhuntStaticPing: true,
    speedhuntLivePing: true,
    reason: null,
    repeat: false,
  });
  assert.equal(speedhuntActions(anna, { ...base, limits: {} }).speedhuntLivePing, false);
  assert.equal(speedhuntActions(ben, base).speedhuntStaticPing, false, 'already live');
  assert.equal(speedhuntActions(ben, base).speedhuntLivePing, false, 'already live');
  assert.equal(speedhuntActions(cleo, base).reason, 'onBreak');
  assert.equal(speedhuntActions(dan, base).reason, 'caught');
  const open = speedhuntActions(anna, {
    ...base,
    requests: [{ type: 'speedhuntStaticPing', targetMemberId: 11, status: 'approved' }],
  });
  assert.equal(open.speedhuntStaticPing, false);
  assert.equal(open.speedhuntLivePing, false);
  assert.equal(open.reason, 'open');
  assert.equal(speedhuntActions(anna, { ...base, running: false }).reason, 'stopped');
});

test('a ping that starts a speedhunt needs a joker of the hunters pool', () => {
  const [anna] = participantsView(hunterStatus, 0, at('2026-11-09T12:00:00Z'));
  const starting = { ...anna, speedhunt: { ...anna.speedhunt, startsRun: true } };
  const running = { ...anna, speedhunt: { ...anna.speedhunt, startsRun: false, running: true } };
  const base = { requests: [], running: true, limits: { fixedLiveMinutes: 5 } };
  const empty = speedhuntPoolView({
    inventories: [
      { memberId: null, type: 'speedhunt', granted: 2, used: 2, reserved: 0, available: 0 },
    ],
    reservations: [],
  });
  assert.deepEqual(empty, { granted: 2, used: 2, reserved: 0, available: 0, overAllocated: 0 });
  const refused = speedhuntActions(starting, { ...base, pool: empty });
  assert.equal(refused.speedhuntStaticPing, false);
  assert.equal(refused.speedhuntLivePing, false);
  assert.equal(refused.reason, 'noSpeedhuntJoker');
  assert.ok(
    speedhuntActions(running, { ...base, pool: empty }).speedhuntStaticPing,
    'a run uses none',
  );
  assert.ok(
    speedhuntActions(starting, { ...base, pool: { ...empty, available: 1 } }).speedhuntStaticPing,
  );
  assert.ok(
    speedhuntActions(starting, base).speedhuntStaticPing,
    'unknown pool: the server decides',
  );
  assert.equal(speedhuntPoolView({ inventories: [], reservations: [] }), null);
  assert.ok(readsJokers('hunter') && readsJokers('player') && !readsJokers('spectator'));
});

test('repeat targets use separate static and live approvals and honor hard blocking', () => {
  const [anna] = participantsView(hunterStatus, 0, at('2026-11-09T12:00:00Z'));
  const participant = { ...anna, speedhunt: { ...anna.speedhunt, startsRun: true } };
  const limits = {
    fixedLiveMinutes: 5,
    allowConsecutiveSpeedhunts: false,
    limitEnforcement: 'warn',
    requestApprovals: { speedhuntStaticPing: true, speedhuntLivePing: false },
  };
  const base = { requests: [], running: true, lastSpeedhuntMemberId: 11, limits };
  assert.deepEqual(speedhuntActions(participant, base), {
    speedhuntStaticPing: true,
    speedhuntLivePing: false,
    reason: null,
    repeat: true,
  });
  const blocked = speedhuntActions(participant, {
    ...base,
    limits: { ...limits, limitEnforcement: 'block' },
  });
  assert.equal(blocked.speedhuntStaticPing, false);
  assert.equal(blocked.speedhuntLivePing, false);
  assert.equal(blocked.repeat, true);
  assert.equal(speedhuntActions(anna, base).speedhuntLivePing, true, 'continuation');
  assert.equal(speedhuntActions(participant, { ...base, lastSpeedhuntMemberId: 12 }).repeat, false);
});

test('hunter timetable slots collapse simultaneous pings and advance the countdown at the scheduled time', () => {
  const now = at('2026-11-09T12:00:00Z');
  const slots = [
    { scheduledAt: '2026-11-09T12:05:00Z' },
    { scheduledAt: '2026-11-09T12:00:01Z' },
    { scheduledAt: '2026-11-09T13:00:01+01:00', memberId: 11, state: 'sent' },
    { scheduledAt: 'bad' },
  ];
  assert.deepEqual(timetableSlotsView(slots, 500, now), [
    { scheduledAt: '2026-11-09T12:00:01.000Z', upcoming: true, remainingMs: 500 },
    { scheduledAt: '2026-11-09T12:05:00.000Z', upcoming: true, remainingMs: 299500 },
  ]);
  assert.deepEqual(timetableSlotsView(slots, 500, now + 500), [
    { scheduledAt: '2026-11-09T12:00:01.000Z', upcoming: false, remainingMs: 0 },
    { scheduledAt: '2026-11-09T12:05:00.000Z', upcoming: true, remainingMs: 299000 },
  ]);
});

test('timetable pings show scheduled, due, stopped, notRunning, offline, sent, skipped, failed, break and out', () => {
  const now = at('2026-11-09T12:00:00Z');
  const participants = participantsView(hunterStatus, 0, now);
  const ping = (entryId, memberId, time, state) => ({
    entryId,
    memberId,
    scheduledAt: `2026-11-09T${time}:00Z`,
    state,
    stateAt: null,
    fakeAllowed: null,
  });
  const pings = [
    ping(1, 11, '11:40', 'sent'),
    ping(2, 12, '11:50', 'skipped'),
    ping(3, 11, '11:55', 'failed'),
    ping(4, 12, '11:59', 'scheduled'),
    ping(5, 13, '12:10', 'scheduled'),
    ping(6, 13, '12:30', 'scheduled'),
    ping(7, 14, '12:10', 'scheduled'),
    ping(8, 11, '12:05', 'scheduled'),
    { entryId: 9, scheduledAt: 'bad', state: 'sent' },
    ping(10, 11, '12:06', 'mystery'),
    ping(11, 13, '11:57', 'scheduled'),
    ping(12, 13, '11:59', 'scheduled'),
  ];
  const running = timetableView(pings, {
    participants,
    offsetMs: 0,
    now,
    running: true,
    timetableRunning: true,
  });
  assert.deepEqual(
    running.map((item) => [item.entryId, item.state]),
    [
      [1, 'sent'],
      [2, 'skipped'],
      [3, 'failed'],
      [11, 'due'],
      [4, 'due'],
      [12, 'protected'],
      [8, 'scheduled'],
      [5, 'protected'],
      [7, 'out'],
      [6, 'scheduled'],
    ],
  );
  const anna = running.find((item) => item.entryId === 8);
  assert.equal(anna.name, 'Anna');
  assert.equal(anna.remainingMs, 300000);
  assert.ok(anna.upcoming && !running.find((item) => item.entryId === 4).upcoming);
  // A past-due scheduled ping: sent now only while the game runs and the timetable's execution is on.
  const pastDue = (options) =>
    timetableView(pings, { participants, offsetMs: 0, now, ...options })
      .filter((item) => item.entryId === 4 || item.entryId === 11 || item.entryId === 8)
      .map((item) => [item.entryId, item.state]);
  assert.deepEqual(pastDue({ running: false, timetableRunning: false }), [
    [11, 'stopped'],
    [4, 'stopped'],
    [8, 'scheduled'],
  ]);
  assert.deepEqual(pastDue({ running: true, timetableRunning: false }), [
    [11, 'notRunning'],
    [4, 'notRunning'],
    [8, 'scheduled'],
  ]);
  assert.deepEqual(pastDue({ running: true }), [
    [11, 'notRunning'],
    [4, 'notRunning'],
    [8, 'scheduled'],
  ]);
  // A page without its connection cannot know: whatever the last status said, it shows connection lost.
  for (const options of [
    { running: true, timetableRunning: true },
    { running: false, timetableRunning: false },
  ]) {
    assert.deepEqual(pastDue({ ...options, connected: false }), [
      [11, 'offline'],
      [4, 'offline'],
      [8, 'scheduled'],
    ]);
  }
  // Pings that are over keep their outcome whatever the game does.
  assert.equal(
    timetableView(pings, { participants, offsetMs: 0, now, running: false, connected: false })[0]
      .state,
    'sent',
  );
});

test('a fake is offered only for a ping more than 15 s ahead, by the clock and not the last read', () => {
  const read = at('2026-11-09T12:00:00Z');
  const ping = (entryId, time, fakeAllowed = true) => ({
    entryId,
    memberId: 11,
    scheduledAt: `2026-11-09T${time}Z`,
    state: 'scheduled',
    stateAt: null,
    fakeAllowed,
  });
  // The server allowed fakes on all three when the page read the timetable at 12:00:00.
  const pings = [
    ping(1, '12:00:30'),
    ping(2, '12:01:00'),
    ping(3, '12:05:00'),
    ping(4, '12:05:00', false),
  ];
  const allowed = (now, offsetMs = 0) =>
    timetableView(pings, { offsetMs, now, running: true, timetableRunning: true })
      .filter((item) => item.fakeAllowed)
      .map((item) => item.entryId);
  assert.deepEqual(allowed(read), [1, 2, 3]);
  assert.deepEqual(allowed(read + 14999), [1, 2, 3], '15.001 s ahead is still allowed');
  assert.deepEqual(allowed(read + 15000), [2, 3], 'exactly 15 s ahead is too late');
  assert.deepEqual(allowed(read + 40000), [2, 3], 'the first ping is past, the second 20 s ahead');
  assert.deepEqual(allowed(read + 50000), [3], 'the second ping is 10 s ahead');
  assert.deepEqual(allowed(read + 60000), [3], 'a ping whose time has come is never offered');
  // The server's clock decides: this device is 50 s behind it.
  assert.deepEqual(allowed(read, 50000), [3]);
  assert.ok(fakeStillAllowed(pings[2], 0, read + 284999));
  assert.ok(!fakeStillAllowed(pings[2], 0, read + 285000));
  assert.ok(!fakeStillAllowed(pings[3], 0, read));
  assert.ok(!fakeStillAllowed({ fakeAllowed: true, scheduledAt: 'bad' }, 0, read));
  assert.ok(!fakeStillAllowed(undefined, 0, read));
  // Fake planning offers the timetable only while one of these pings is still allowed.
  const inventory = inventoryByType({ inventories: [{ type: 'fakePing', available: 1 }] });
  const timetableUse = (now) =>
    jokerAvailability('fakePing', {
      inventory,
      requests: [],
      status: {},
      running: true,
      offsetMs: 0,
      now,
      pings: timetableView([pings[0]], { offsetMs: 0, now, running: true, timetableRunning: true }),
    }).uses.timetable;
  assert.deepEqual(timetableUse(read), { enabled: true, reason: null });
  assert.deepEqual(timetableUse(read + 20000), { enabled: false, reason: 'noPing' });
});

test("a member's own break marks their own pings and allows no fake inside it", () => {
  const now = at('2026-11-09T12:00:00Z');
  const own = {
    memberId: 11,
    caught: false,
    break: breakView(
      { active: true, startedAt: '2026-11-09T11:55:00Z', endsAt: '2026-11-09T12:10:00Z' },
      0,
      now,
    ),
  };
  const ping = (entryId, time) => ({
    entryId,
    memberId: 11,
    scheduledAt: `2026-11-09T${time}:00Z`,
    state: 'scheduled',
    stateAt: null,
    fakeAllowed: true,
  });
  const view = timetableView([ping(1, '12:05'), ping(2, '12:20')], {
    participants: [own],
    offsetMs: 0,
    now,
    running: true,
  });
  assert.deepEqual(
    view.map((item) => [item.entryId, item.state, item.fakeAllowed]),
    [
      [1, 'protected', false],
      [2, 'scheduled', true],
    ],
  );
});

test('fakes: valid requests only, ping numbers within the limit, one unbound speedhunt fake', () => {
  assert.deepEqual(fakePingNumbers(4), [1, 2, 3, 4]);
  assert.equal(fakePingNumbers(null), null);
  assert.deepEqual(
    fakeRequest({ kind: 'timetable', entryId: 40, latitude: 47.1234567, longitude: 8.5 }),
    {
      type: 'jokerFakePing',
      parameters: { entryId: 40, latitude: 47.123457, longitude: 8.5 },
    },
  );
  assert.deepEqual(fakeRequest({ kind: 'speedhunt', pingNumber: 2, latitude: 1, longitude: 2 }), {
    type: 'jokerFakePing',
    parameters: { pingNumber: 2, latitude: 1, longitude: 2 },
  });
  assert.equal(fakeRequest({ kind: 'speedhunt', pingNumber: 0, latitude: 1, longitude: 2 }), null);
  assert.equal(fakeRequest({ kind: 'timetable', entryId: 40, latitude: 91, longitude: 2 }), null);
  assert.equal(fakeRequest({ kind: 'timetable', latitude: 1, longitude: 2 }), null);

  const inventory = inventoryByType({ inventories: [{ type: 'fakePing', available: 1 }] });
  const base = { inventory, requests: [], status: {}, running: true, offsetMs: 0, now: 0 };
  const ping = [{ fakeAllowed: true, upcoming: true }];
  const armedSpeedhunt = [{ type: 'fakePing', use: 'speedhunt', kind: 'armed' }];
  // One joker, two uses: a timetable ping needs one that can carry a fake; the next speedhunt holds one.
  const noPing = jokerAvailability('fakePing', base);
  assert.ok(noPing.enabled);
  assert.deepEqual(noPing.uses, {
    timetable: { enabled: false, reason: 'noPing' },
    speedhunt: { enabled: true, reason: null },
    runningSpeedhunt: { enabled: false, reason: 'noRunningHunt' },
  });
  assert.ok(jokerAvailability('fakePing', { ...base, pings: ping }).uses.timetable.enabled);
  const planned = jokerAvailability('fakePing', {
    ...base,
    pings: ping,
    reservations: armedSpeedhunt,
  });
  assert.ok(planned.enabled);
  assert.equal(planned.uses.speedhunt.reason, 'planned');
  assert.equal(
    jokerAvailability('fakePing', { ...base, reservations: armedSpeedhunt }).reason,
    'noFakeUse',
  );
  assert.ok(
    jokerAvailability('fakePing', {
      ...base,
      reservations: [{ type: 'fakePing', use: 'speedhunt', kind: 'bound' }],
    }).uses.speedhunt.enabled,
    'a bound fake does not hold the next one',
  );
  assert.deepEqual(fakeUseAvailability(), {
    timetable: { enabled: false, reason: 'noPing' },
    speedhunt: { enabled: true, reason: null },
    runningSpeedhunt: { enabled: false, reason: 'noRunningHunt' },
  });
  const [own] = reservationsView({
    reservations: [
      { id: 3, type: 'fakePing', armed: true, use: 'timetable', fake: { entryId: 40 } },
    ],
  });
  assert.equal(own.entryId, 40);
  assert.equal(own.use, 'timetable');
});

test('a running fake selects an anonymous remaining slot and holds only its own run', () => {
  const running = { runToken: 'a'.repeat(32), firstPing: 2, lastPing: 4 };
  const selection = { kind: 'runningSpeedhunt', running, latitude: 47, longitude: 8 };
  assert.deepEqual(runningFakeChoice({ runningFake: running }), running);
  assert.equal(runningFakeChoice({ runningFake: { ...running, firstPing: 5 } }), null);
  assert.equal(fakeRequest({ ...selection, pingNumber: 1 }), null);
  assert.deepEqual(fakeRequest({ ...selection, pingNumber: 3 }), {
    type: 'jokerFakePing',
    parameters: { runToken: running.runToken, pingNumber: 3, latitude: 47, longitude: 8 },
  });
  const reservations = [
    {
      type: 'fakePing',
      use: 'runningSpeedhunt',
      kind: 'armed',
      runToken: running.runToken,
    },
  ];
  assert.equal(
    fakeUseAvailability({ running, reservations }).runningSpeedhunt.reason,
    'runningFakePlanned',
  );
  const nextRun = { ...running, runToken: 'b'.repeat(32) };
  assert.ok(fakeUseAvailability({ running: nextRun, reservations }).runningSpeedhunt.enabled);
  assert.ok(fakeUseAvailability({ running, reservations }).speedhunt.enabled);
});

test('an open fake picker uses fresh slots and stays pinned to the original hunt', () => {
  const runningFake = { runToken: 'a'.repeat(32), firstPing: 3, lastPing: 4 };
  const selected = selectedRunningFakeChoice(runningFake.runToken, { runningFake });
  assert.equal(selected.firstPing, 3);
  assert.equal(
    fakeRequest({
      kind: 'runningSpeedhunt',
      running: selected,
      pingNumber: 2,
      latitude: 47,
      longitude: 8,
    }),
    null,
  );
  assert.equal(selectedRunningFakeChoice(runningFake.runToken, {}), null);
  assert.equal(
    selectedRunningFakeChoice(runningFake.runToken, {
      runningFake: { ...runningFake, runToken: 'b'.repeat(32) },
    }),
    null,
  );
});

test('answers and refusals of the server read in the app language, German or else English', () => {
  const answer = { message: 'You are already on a break.', messageDe: 'Du machst schon Pause.' };
  assert.equal(serverText(answer, 'de'), answer.messageDe);
  assert.equal(serverText(answer, 'fr'), answer.message);
  assert.equal(serverText({ message: 'English only', messageDe: null }, 'de'), 'English only');
  assert.equal(refusalText(JSON.stringify(answer), 'de'), answer.messageDe);
  assert.equal(refusalText(JSON.stringify(answer), 'en'), answer.message);
  // Whatever carries no reason for members stays as it came: a stack trace, a proxy's page, other JSON.
  for (const body of [
    'x.y.Exception: Broken\n\tat a.b',
    '<html>502</html>',
    '',
    'null',
    '{"errors":[]}',
  ]) {
    assert.equal(refusalText(body, 'de'), body);
  }
});

test('membership is settled with the first answer, and at once for administrators', () => {
  const user = { id: 5 };
  assert.equal(gameMembershipKnown(user, { key: null, membership: 'unknown' }), false);
  assert.equal(gameMembershipKnown(user, { key: '5', membership: 'unknown' }), false);
  assert.equal(gameMembershipKnown(user, { key: '6', membership: 'member' }), false);
  assert.equal(gameMembershipKnown(user, { key: '5', membership: 'member' }), true);
  assert.equal(gameMembershipKnown(user, { key: '5', membership: 'none' }), true);
  const administrator = { id: 1, administrator: true };
  assert.equal(gameMembershipKnown(administrator, { key: null, membership: 'unknown' }), true);
});

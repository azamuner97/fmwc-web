import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  NOW_ROW_LIMIT,
  RELAY_ROW_MS,
  liveSharesView,
  nowInfoText,
  nowRows,
  nowText,
  ownOldLocation,
} from './gameNow.js';
import { gameTranslator } from './gameText.js';
import { formatClock } from './gameView.js';

const locale = (name) =>
  JSON.parse(readFileSync(new URL(`../resources/l10n/${name}.json`, import.meta.url), 'utf8'));
const en = locale('en');
const de = locale('de');
// Every key the rendered rows used, checked against both locales at the end.
const usedKeys = new Set();
const text = (key) => {
  usedKeys.add(key);
  return en[key] ?? key;
};
// Without group names the role words fill the placeholders; `named` has the session's groups.
const t = gameTranslator(text);
const named = gameTranslator(text, { player: 'Anarchist:in', supporter: ' ', hunter: 'Tschugger' });

const NOW = Date.parse('2026-12-09T14:00:00Z');
const iso = (minutes) => new Date(NOW + minutes * 60000).toISOString();
const clock = (minutes) => formatClock(iso(minutes));

const ids = (result) => result.rows.map((row) => row.id);
const rendered = (result) =>
  result.rows.map((row) => {
    const { title, detail } = nowText(t, row);
    return detail ? `${title} | ${detail}` : title;
  });
const byId = (result, id) => result.rows.find((row) => row.id === id);
const textOf = (result, id) => {
  const { title, detail } = nowText(t, byId(result, id));
  return detail ? `${title} | ${detail}` : title;
};

// Players and supporters ---------------------------------------------------------------------------------

const overview = [
  { memberId: 40, role: 'player', number: 1, name: 'Me', caught: false },
  { memberId: 41, role: 'supporter', number: 1, name: 'Ben', caught: false },
  { memberId: 42, role: 'player', number: 2, name: 'Carla', caught: false },
];

const playerStatus = (changes = {}) => ({
  speedhunt: { active: false },
  break: { active: false },
  participantOverview: overview,
  fakes: [],
  plannedBreaks: [],
  live: [],
  receiving: [],
  proximity: [],
  exposed: false,
  ...changes,
});

const player = (status, extra = {}) =>
  nowRows({
    role: 'player',
    memberId: 40,
    status,
    running: true,
    offsetMs: 0,
    now: NOW,
    ...extra,
  });

const fullPlayerStatus = () =>
  playerStatus({
    speedhunt: {
      active: true,
      pingCount: 2,
      pingLimit: 5,
      pingHistory: [
        { number: 1, sentAt: iso(-10) },
        { number: 2, sentAt: iso(-2) },
      ],
    },
    break: { active: true, startedAt: iso(-5), endsAt: iso(12) },
    plannedBreaks: [{ breakId: 9, reservationId: 19, startsAt: iso(70), state: 'planned' }],
    // Two streams with one timer and reason: one row.
    live: [
      { source: 'manual', audiences: ['hunters'], endsAt: iso(40), reason: 'Practice' },
      { source: 'manual', audiences: ['players'], endsAt: iso(40), reason: 'Practice' },
    ],
    hunterPositions: {
      live: true,
      liveUntil: iso(41),
      liveDelivered: true,
      lastDeliveredAt: iso(-1),
    },
    receiving: [{ memberId: 41, name: 'Ben', source: 'manual', endsAt: iso(45) }],
    proximity: [
      { memberId: 41, name: 'Ben', phase: 'close', deadline: iso(2) },
      { memberId: 42, name: 'Carla', phase: 'paused', remainingSeconds: 45 },
      { memberId: 43, name: 'Dora', phase: 'overdue' },
      { memberId: 44, name: 'Eve', phase: 'separating', deadline: iso(1) },
    ],
    exposed: true,
    monitoring: {
      outsideSince: iso(-1),
      liveAt: iso(3),
      location: 'stale',
      lastFixAt: iso(-20),
    },
  });

const playerDetails = {
  timetable: [
    { entryId: 1, scheduledAt: iso(-5), memberId: 40, state: 'sent' },
    // Inside the own break: protected, not the next ping.
    { entryId: 2, scheduledAt: iso(10), memberId: 40, state: 'scheduled' },
    { entryId: 3, scheduledAt: iso(20), memberId: 40, state: 'scheduled', fakeAllowed: false },
  ],
  jokers: {
    inventories: [],
    reservations: [
      {
        id: 5,
        type: 'fakePing',
        use: 'timetable',
        armed: true,
        fake: { entryId: 3, scheduledAt: iso(20), latitude: 1, longitude: 2 },
      },
    ],
  },
  requests: [],
};

test('player rows: each state with its severity, deadline and text', () => {
  const result = player(fullPlayerStatus(), playerDetails);

  assert.deepEqual(ids(result), [
    'live:0',
    'speedhunt',
    'exposed',
    'proximity:41',
    'outside',
    'gps',
    'proximity:42',
    'proximity:43',
    'break',
    'proximity:44',
    'hunterPositions',
    'receiving:41:0',
  ]);
  assert.deepEqual(
    result.rows.map((row) => row.severity),
    [
      'red',
      'red',
      'red',
      'orange',
      'orange',
      'orange',
      'orange',
      'orange',
      'green',
      'blue',
      'blue',
      'blue',
    ],
  );
  assert.equal(
    textOf(result, 'speedhunt'),
    `Speedhunt running | Ping 2 of 5 · Last at ${clock(-2)}`,
  );
  assert.equal(byId(result, 'speedhunt').remainingMs, null);
  assert.equal(
    textOf(result, 'live:0'),
    `Your live location goes to hunters and players | Until ${clock(40)} · Practice`,
  );
  assert.equal(byId(result, 'live:0').remainingMs, 40 * 60000);
  assert.equal(
    textOf(result, 'exposed'),
    'Hunters see an approximate circle around you | Move apart.',
  );
  assert.equal(
    textOf(result, 'outside'),
    `Outside the playing field since ${clock(-1)} | Live ping to hunters at ${clock(3)} · Go back in.`,
  );
  assert.equal(byId(result, 'outside').deadline, iso(3));
  assert.equal(
    textOf(result, 'gps'),
    `No fresh GPS since ${clock(-20)} | Your last known location keeps counting.`,
  );
  assert.equal(
    textOf(result, 'proximity:41'),
    `Too close to Ben (Supporter 1) | Hunters see a circle at ${clock(2)} · You can see each other's tracker.`,
  );
  assert.equal(byId(result, 'proximity:41').remainingMs, 2 * 60000);
  assert.equal(
    textOf(result, 'proximity:42'),
    'Too close to Carla (Player 2) | Countdown paused with 0:45 left',
  );
  assert.equal(byId(result, 'proximity:42').deadline, null);
  // A member the roster does not list keeps the name the episode carries.
  assert.equal(textOf(result, 'proximity:43'), 'Too close to Dora | Move apart.');
  assert.equal(
    textOf(result, 'proximity:44'),
    `Far enough from Eve | Shared tracker access ends at ${clock(1)}`,
  );
  assert.equal(textOf(result, 'break'), `On break – protected until ${clock(12)}`);
  assert.equal(byId(result, 'break').remainingMs, 12 * 60000);
  assert.equal(
    textOf(result, 'hunterPositions'),
    `You receive the positions of the hunters until ${clock(41)} | See the map.`,
  );
  assert.equal(
    textOf(result, 'receiving:41:0'),
    `You receive the live location of Ben (Supporter 1) | Until ${clock(45)} · Manual live tracking`,
  );
  assert.deepEqual(
    result.rows.map((row) => row.icon),
    [
      'live',
      'speedhunt',
      'circle',
      'close',
      'outside',
      'gps',
      'close',
      'close',
      'break',
      'separated',
      'hunters',
      'receiving',
    ],
  );
  assert.equal(
    nowInfoText(t, result.info),
    `Next: your Silenthunt-Ping ${clock(20)} (20:00) · break planned ${clock(70)} · fake armed for ${clock(20)}`,
  );
});

test('rows sort by severity, then the soonest deadline; five show and the rest count as hidden', () => {
  const result = player(fullPlayerStatus(), playerDetails);
  assert.equal(NOW_ROW_LIMIT, 5);
  assert.deepEqual(
    result.visible.map((row) => row.id),
    ['live:0', 'speedhunt', 'exposed', 'proximity:41', 'outside'],
  );
  assert.equal(result.hidden, 7);
  assert.equal(result.rows.length, 12);

  // Equal severity: the soonest deadline first, rows without one last in their order.
  const blue = player(
    playerStatus({
      receiving: [
        { memberId: 41, name: 'Ben', source: 'manual' },
        { memberId: 42, name: 'Carla', source: 'geofence', endsAt: iso(30) },
        { memberId: 42, name: 'Carla', source: 'manual', endsAt: iso(5) },
      ],
    }),
  );
  assert.deepEqual(ids(blue), ['receiving:42:2', 'receiving:42:1', 'receiving:41:0']);
  assert.equal(blue.hidden, 0);
  assert.deepEqual(blue.visible, blue.rows);

  // Exactly five rows hide nothing.
  const five = player(
    playerStatus({
      receiving: [1, 2, 3, 4, 5].map((index) => ({
        memberId: 41,
        name: 'Ben',
        source: 'manual',
        endsAt: iso(index),
      })),
    }),
  );
  assert.equal(five.rows.length, 5);
  assert.equal(five.hidden, 0);
});

test('a caught participant sees only that they are caught', () => {
  const status = fullPlayerStatus();
  status.participantOverview = overview.map((item) =>
    item.memberId === 40 ? { ...item, caught: true } : item,
  );
  const result = player(status, playerDetails);
  assert.equal(result.caught, true);
  assert.deepEqual(ids(result), ['caught']);
  assert.deepEqual(result.visible, result.rows);
  assert.equal(result.hidden, 0);
  assert.equal(result.info, null);
  assert.equal(result.rows[0].severity, 'grey');
  assert.deepEqual(rendered(result), ["You're caught and out of the game."]);

  // Another participant's catch changes nothing.
  status.participantOverview = overview.map((item) =>
    item.memberId === 41 ? { ...item, caught: true } : item,
  );
  assert.equal(player(status, playerDetails).caught, false);
  assert.equal(player(status, playerDetails).rows.length, 12);
});

test('the own geofence live ping to hunters and being outside merge into one red row (PD5)', () => {
  const geofence = {
    source: 'geofence',
    audiences: ['hunters'],
    endsAt: iso(10),
    reason: 'Left at the river',
  };
  const toPlayers = { ...geofence, audiences: ['players'] };
  const merged = player(
    playerStatus({ live: [geofence, toPlayers], monitoring: { outsideSince: iso(-6) } }),
  );
  assert.deepEqual(ids(merged), ['live:0']);
  assert.equal(merged.rows[0].severity, 'red');
  assert.equal(merged.rows[0].icon, 'outside');
  assert.equal(merged.rows[0].deadline, iso(10));
  assert.deepEqual(rendered(merged), [
    `Outside the playing field – your live location goes to hunters and players | Until ${clock(10)} · Left at the river · Go back in.`,
  ]);

  // During a break the ping withholds the hunters: it is no exposure, and the live ping to hunters still waits.
  const protectedPing = player(
    playerStatus({
      live: [toPlayers],
      monitoring: { outsideSince: iso(-6), liveAt: iso(8) },
    }),
  );
  assert.deepEqual(ids(protectedPing), ['outside', 'live:0']);
  assert.deepEqual(
    protectedPing.rows.map((row) => row.severity),
    ['orange', 'blue'],
  );
  assert.deepEqual(rendered(protectedPing), [
    `Outside the playing field since ${clock(-6)} | Live ping to hunters at ${clock(8)} · Go back in.`,
    `Your live location goes to players | Until ${clock(10)} · Outside the playing field · Left at the river`,
  ]);

  // Back inside while the geofence ping still runs: a plain own live row that names its cause.
  const inside = player(
    playerStatus({
      live: [
        { ...geofence, reason: undefined },
        { ...toPlayers, reason: undefined },
      ],
    }),
  );
  assert.deepEqual(rendered(inside), [
    `Your live location goes to hunters and players | Until ${clock(10)} · Outside the playing field`,
  ]);
  assert.equal(inside.rows[0].icon, 'live');

  // Outside without an automatic live ping (automation off or the Tool not acting): no countdown.
  const outside = player(playerStatus({ monitoring: { outsideSince: iso(-6) } }));
  assert.deepEqual(rendered(outside), [
    `Outside the playing field since ${clock(-6)} | Go back in.`,
  ]);
  assert.equal(outside.rows[0].remainingMs, null);

  // A manual ping to hunters while outside does not merge.
  const manual = player(
    playerStatus({
      live: [{ source: 'manual', audiences: ['hunters'] }],
      monitoring: { outsideSince: iso(-6) },
    }),
  );
  assert.deepEqual(ids(manual), ['live:0', 'outside']);
});

test('own streams with one source, timer and reason are one row; other timers stay apart', () => {
  const stream = (audience, changes = {}) => ({
    source: 'manual',
    audiences: [audience],
    endsAt: iso(20),
    reason: 'Check',
    ...changes,
  });

  const one = player(playerStatus({ live: [stream('hunters'), stream('players')] }));
  assert.deepEqual(ids(one), ['live:0']);
  assert.equal(one.rows[0].severity, 'red');
  assert.equal(one.rows[0].deadline, iso(20));
  assert.deepEqual(rendered(one), [
    `Your live location goes to hunters and players | Until ${clock(20)} · Check`,
  ]);

  // Another timer, another reason or no timer: a row each, red only with the hunters.
  const apart = player(
    playerStatus({
      live: [
        stream('hunters'),
        stream('players', { endsAt: iso(30) }),
        stream('supporters', { endsAt: iso(30), reason: 'Photo' }),
      ],
    }),
  );
  assert.deepEqual(ids(apart), ['live:0', 'live:1', 'live:2']);
  assert.deepEqual(rendered(apart), [
    `Your live location goes to hunters | Until ${clock(20)} · Check`,
    `Your live location goes to players | Until ${clock(30)} · Check`,
    `Your live location goes to supporters | Until ${clock(30)} · Photo`,
  ]);
  assert.deepEqual(
    apart.rows.map((row) => row.severity),
    ['red', 'blue', 'blue'],
  );
  const untimed = player(
    playerStatus({ live: [stream('hunters', { endsAt: undefined }), stream('players')] }),
  );
  assert.deepEqual(rendered(untimed), [
    'Your live location goes to hunters | Check',
    `Your live location goes to players | Until ${clock(20)} · Check`,
  ]);

  // The automation's geofence stream to hunters and a manual stream: the red outside row (PD5) and the manual
  // row, whose two audiences share one timer.
  const both = player(
    playerStatus({
      live: [
        { source: 'geofence', audiences: ['hunters'] },
        stream('players', { reason: undefined }),
        stream('supporters', { reason: undefined }),
      ],
      monitoring: { outsideSince: iso(-3) },
    }),
  );
  assert.deepEqual(ids(both), ['live:0', 'live:1']);
  assert.deepEqual(
    both.rows.map((row) => [row.severity, row.icon]),
    [
      ['red', 'outside'],
      ['blue', 'live'],
    ],
  );
  assert.deepEqual(rendered(both), [
    'Outside the playing field – your live location goes to hunters | Go back in.',
    `Your live location goes to players and supporters | Until ${clock(20)} · Manual live tracking`,
  ]);
});

test("another participant's streams that share source and timer are one receiving row", () => {
  const result = player(
    playerStatus({
      receiving: [
        { memberId: 41, name: 'Ben', source: 'manual', endsAt: iso(45) },
        { memberId: 41, name: 'Ben', source: 'manual', endsAt: iso(45) },
        { memberId: 41, name: 'Ben', source: 'geofence' },
        { memberId: 42, name: 'Carla', source: 'manual', endsAt: iso(45) },
      ],
    }),
  );
  assert.deepEqual(ids(result), ['receiving:41:0', 'receiving:42:2', 'receiving:41:1']);
  assert.deepEqual(rendered(result), [
    `You receive the live location of Ben (Supporter 1) | Until ${clock(45)} · Manual live tracking`,
    `You receive the live location of Carla (Player 2) | Until ${clock(45)} · Manual live tracking`,
    'You receive the live location of Ben (Supporter 1) | Outside the playing field',
  ]);
});

test('hunter positions: a live relay until its deadline, a one-off relay for ten minutes (PD4)', () => {
  const oneOff = playerStatus({
    hunterPositions: { live: false, liveDelivered: false, lastDeliveredAt: iso(-9) },
  });
  const shown = player(oneOff);
  assert.deepEqual(rendered(shown), [
    `Positions of the hunters delivered at ${clock(-9)} | See the map.`,
  ]);
  assert.equal(shown.rows[0].deadline, null);
  assert.equal(RELAY_ROW_MS, 10 * 60000);
  assert.deepEqual(ids(player(oneOff, { now: NOW + 59000 })), ['hunterPositions']);
  assert.deepEqual(ids(player(oneOff, { now: NOW + 60000 })), []);
  // The window counts in server time: this device's clock is two minutes behind.
  assert.deepEqual(ids(player(oneOff, { now: NOW + 60000 - 120000, offsetMs: 120000 })), []);
  assert.deepEqual(ids(player(oneOff, { now: NOW + 59000 - 120000, offsetMs: 120000 })), [
    'hunterPositions',
  ]);

  const waiting = player(playerStatus({ hunterPositions: { live: true, liveDelivered: false } }));
  assert.deepEqual(rendered(waiting), [
    'You receive the positions of the hunters | Waiting for the first positions.',
  ]);
  assert.equal(waiting.rows[0].remainingMs, null);

  // A live relay wins over a recent one-off relay.
  const both = player(
    playerStatus({
      hunterPositions: {
        live: true,
        liveUntil: iso(5),
        liveDelivered: true,
        lastDeliveredAt: iso(-1),
      },
    }),
  );
  assert.equal(both.rows.length, 1);
  assert.equal(both.rows[0].deadline, iso(5));
});

test('no player row reveals a speedhunt target, the target included', () => {
  const progress = {
    active: true,
    pingCount: 1,
    pingLimit: 5,
    pingHistory: [{ number: 1, sentAt: iso(-1) }],
  };
  const others = player(playerStatus({ speedhunt: progress }));
  // What only hunters and spectators see, and a live speedhunt ping the server never lists for players: if a
  // player's status carried any of it, the panel would still show nothing of it.
  const target = player(
    playerStatus({
      speedhunt: progress,
      live: [{ source: 'speedhunt', audiences: ['hunters'], endsAt: iso(5) }],
      receiving: [{ memberId: 41, name: 'Ben', source: 'speedhunt', endsAt: iso(5) }],
      participants: [
        {
          memberId: 40,
          name: 'Me',
          role: 'player',
          speedhunt: { running: true, live: true, pings: 1 },
        },
      ],
      liveShares: [{ memberId: 40, name: 'Me', source: 'speedhunt', audiences: ['hunters'] }],
      lastSpeedhuntMemberId: 40,
    }),
  );
  assert.deepEqual(target, others);
  assert.deepEqual(rendered(target), [`Speedhunt running | Ping 1 of 5 · Last at ${clock(-1)}`]);

  const keys = new Set();
  const recording = (key, values) => {
    keys.add(key);
    return t(key, values);
  };
  for (const result of [target, player(fullPlayerStatus(), playerDetails)]) {
    for (const row of result.rows) {
      const { title, detail } = nowText(recording, row);
      assert.doesNotMatch(`${title} ${detail}`, /Speedhunt on|live to/);
    }
  }
  for (const key of [
    'gameNowSpeedhuntOn',
    'gameNowShareHunters',
    'gameNowShareTo',
    'gameNowLiveTo',
  ]) {
    assert.equal(keys.has(key), false);
  }
});

// Hunters and spectators -------------------------------------------------------------------------------

const participant = (memberId, role, number, name, changes = {}) => ({
  memberId,
  role,
  number,
  name,
  caught: false,
  speedhunt: { running: false, pings: 0, startsRun: true, live: false, revision: 1 },
  break: { active: false },
  ...changes,
});

const huntedSpeedhunt = {
  running: true,
  pings: 2,
  pingHistory: [
    { number: 1, sentAt: iso(-8) },
    { number: 2, sentAt: iso(-3) },
  ],
  startsRun: false,
  live: true,
  liveUntil: iso(8),
  revision: 3,
};

const circle = (changes = {}) => ({
  id: 'c-1',
  latitude: 47.37,
  longitude: 8.54,
  diameterMeters: 200,
  playerCount: 2,
  supporterCount: 0,
  expiresAt: iso(2),
  ...changes,
});

const hunterStatus = () => ({
  speedhunt: { active: true, pingCount: 2, pingLimit: 5 },
  participants: [
    participant(11, 'player', 1, 'Player 1', { speedhunt: huntedSpeedhunt }),
    participant(12, 'player', 2, 'Player 2', {
      break: { active: true, startedAt: iso(-3), endsAt: iso(30) },
    }),
    participant(13, 'supporter', 1, 'Supporter 1', {
      caught: true,
      break: { active: true, startedAt: iso(-3), endsAt: iso(4) },
    }),
    participant(14, 'supporter', 2, 'Supporter 2'),
  ],
  limits: { pingsPerSpeedhunt: 5 },
  lastSpeedhuntMemberId: 11,
  liveShares: [
    { memberId: 11, name: 'Player 1', endsAt: iso(8), source: 'speedhunt' },
    { memberId: 14, name: 'Supporter 2', endsAt: iso(15), source: 'geofence' },
  ],
});

const speedhuntRequests = [
  {
    id: 1,
    type: 'speedhuntLivePing',
    status: 'pending',
    approvalRequired: true,
    targetMemberId: 11,
    targetLabel: 'Player 1',
  },
  {
    id: 2,
    type: 'speedhuntStaticPing',
    status: 'executing',
    approvalRequired: false,
    targetMemberId: 14,
    targetLabel: 'Supporter 2',
  },
  { id: 3, type: 'speedhuntStaticPing', status: 'succeeded', targetMemberId: 14 },
  { id: 4, type: 'speedhuntStaticPing', status: 'pending', approvalRequired: false },
  { id: 5, type: 'jokerBreak', status: 'pending', approvalRequired: true },
];

const hunter = (status, extra = {}) =>
  nowRows({
    role: 'hunter',
    memberId: 50,
    status,
    running: true,
    offsetMs: 0,
    now: NOW,
    circles: [circle(), circle({ id: 'c-2', expiresAt: iso(-1) })],
    requests: speedhuntRequests,
    jokers: {
      inventories: [{ type: 'speedhunt', granted: 3, used: 1, reserved: 0, available: 2 }],
      reservations: [],
    },
    timetable: [{ scheduledAt: iso(-1) }, { scheduledAt: iso(25) }, { scheduledAt: iso(25) }],
    ...extra,
  });

test('hunter rows: speedhunt, live shares, circles, breaks, requests and the summary line', () => {
  const result = hunter(hunterStatus());
  assert.deepEqual(ids(result), [
    'speedhunt:11',
    'share:14:1',
    'circles',
    'break:12',
    'request:2',
    'request:1',
  ]);
  assert.deepEqual(rendered(result), [
    `Speedhunt on Player 1 | Ping 2 of 5 · Live until ${clock(8)}`,
    `Supporter 2 live to hunters | Until ${clock(15)} · Outside the playing field`,
    '1 proximity circle on the map | 2 players',
    `Player 2 on break until ${clock(30)}`,
    'Static ping on Supporter 2 – in progress',
    'Live ping on Player 1 – waiting for approval',
  ]);
  assert.deepEqual(
    result.rows.map((row) => row.severity),
    ['red', 'red', 'orange', 'green', 'blue', 'blue'],
  );
  assert.equal(byId(result, 'speedhunt:11').deadline, iso(8));
  assert.equal(result.hidden, 1);
  assert.equal(
    nowInfoText(t, result.info),
    `3 of 4 in game · 2 speedhunt jokers · next Silenthunt-Ping ${clock(25)} (25:00)`,
  );

  // A running speedhunt without a live ping; more circles; no circles at all.
  const status = hunterStatus();
  status.participants[0].speedhunt = {
    ...huntedSpeedhunt,
    pings: 0,
    live: false,
    liveUntil: undefined,
  };
  status.liveShares = [];
  const quiet = hunter(status, {
    circles: [circle(), circle({ id: 'c-2', playerCount: 1, supporterCount: 2 })],
    requests: [],
  });
  assert.equal(textOf(quiet, 'speedhunt:11'), 'Speedhunt on Player 1 | No ping yet');
  assert.equal(byId(quiet, 'speedhunt:11').deadline, null);
  assert.equal(
    textOf(quiet, 'circles'),
    '2 proximity circles on the map | 3 players · 2 supporters',
  );
  assert.equal(byId(hunter(status, { circles: [] }), 'circles'), undefined);

  // A live speedhunt ping without a deadline and without a run.
  status.participants[0].speedhunt = { ...huntedSpeedhunt, running: false, liveUntil: undefined };
  assert.equal(textOf(hunter(status), 'speedhunt:11'), 'Speedhunt on Player 1 | Live');

  // The game stopped: rows the server still reports stay, the summary line goes.
  assert.equal(hunter(hunterStatus(), { running: false }).info, null);
});

test('more than three participants on break collapse into one hunter row', () => {
  const status = hunterStatus();
  status.participants = [11, 12, 13, 14].map((memberId, index) =>
    participant(memberId, 'player', index + 1, `Player ${index + 1}`, {
      break: { active: true, startedAt: iso(-3), endsAt: iso(40 - index * 5) },
    }),
  );
  status.liveShares = [];
  const result = hunter(status, { circles: [], requests: [] });
  assert.deepEqual(ids(result), ['breaks']);
  assert.deepEqual(rendered(result), [`4 on break, next ends ${clock(25)}`]);
  assert.equal(result.rows[0].deadline, iso(25));

  status.participants.pop();
  assert.deepEqual(ids(hunter(status, { circles: [], requests: [] })), [
    'break:13',
    'break:12',
    'break:11',
  ]);
});

const spectatorStatus = () => ({
  speedhunt: { active: true, pingCount: 2, pingLimit: 5 },
  participants: [
    participant(11, 'player', 1, 'Anna', { speedhunt: huntedSpeedhunt }),
    participant(12, 'player', 2, 'Ben', {
      break: { active: true, startedAt: iso(-3), endsAt: iso(30) },
    }),
    participant(13, 'supporter', 1, 'Carla', { caught: true }),
    participant(14, 'supporter', 2, 'Dora'),
  ],
  limits: { pingsPerSpeedhunt: 5 },
  liveShares: [
    {
      memberId: 11,
      name: 'Anna',
      endsAt: iso(8),
      source: 'speedhunt',
      audiences: ['hunters', 'players', 'supporters'],
    },
    { memberId: 14, name: 'Dora', endsAt: iso(15), source: 'geofence', audiences: ['hunters'] },
    { memberId: 12, name: 'Ben', source: 'manual', reason: 'Lost', audiences: ['supporters'] },
  ],
  monitoring: [
    { memberId: 11, location: 'missing' },
    { memberId: 12, outsideSince: iso(-1), liveAt: iso(20) },
    // Its geofence live ping already reaches the hunters: the live share row says so.
    { memberId: 14, outsideSince: iso(-4) },
    { memberId: 99, location: 'stale', lastFixAt: iso(-30) },
  ],
  proximity: [
    { memberIds: [11, 12], phase: 'close', deadline: iso(2) },
    { memberIds: [12, 14], phase: 'paused', remainingSeconds: 45 },
    { memberIds: [11, 14], phase: 'separating', deadline: iso(1) },
    { memberIds: [11], phase: 'close', deadline: iso(1) },
  ],
});

const spectator = (status, extra = {}) =>
  nowRows({
    role: 'spectator',
    memberId: 60,
    status,
    running: true,
    offsetMs: 0,
    now: NOW,
    circles: [circle()],
    requests: [
      {
        id: 1,
        type: 'speedhuntLivePing',
        status: 'pending',
        approvalRequired: true,
        targetMemberId: 11,
        targetLabel: 'Anna',
      },
    ],
    jokers: null,
    timetable: [{ entryId: 7, scheduledAt: iso(25), state: 'scheduled', memberId: 14 }],
    ...extra,
  });

test('group names label members, audiences and counts; a role without a group keeps its word', () => {
  const result = spectator(spectatorStatus(), {
    circles: [circle({ playerCount: 2, supporterCount: 1 })],
  });
  const text = (id) => {
    const { title, detail } = nowText(named, byId(result, id));
    return detail ? `${title} | ${detail}` : title;
  };
  assert.equal(
    text('speedhunt:11'),
    `Speedhunt on Anna (Anarchist:in 1) | Ping 2 of 5 · Live to Tschugger, Anarchist:in and supporters · Until ${clock(8)}`,
  );
  // The supporters' group name is blank: the role word stands in.
  assert.equal(
    text('share:14:1'),
    `Dora (Supporter 2) live to Tschugger | Until ${clock(15)} · Outside the playing field`,
  );
  assert.equal(text('circles'), '1 proximity circle on the map | Anarchist:in: 2 · 1 supporter');

  const own = player(fullPlayerStatus(), playerDetails);
  const ownText = (id) => {
    const { title, detail } = nowText(named, byId(own, id));
    return detail ? `${title} | ${detail}` : title;
  };
  assert.equal(ownText('exposed'), 'Tschugger see an approximate circle around you | Move apart.');
  assert.match(
    ownText('proximity:41'),
    /^Too close to Ben \(Supporter 1\) \| Tschugger see a circle at /,
  );
});

test('spectator rows: names with roles, every live share with its audiences, monitoring and pairs', () => {
  const result = spectator(spectatorStatus());
  assert.deepEqual(ids(result), [
    'speedhunt:11',
    'share:14:1',
    'pair:11:12',
    'outside:12',
    'circles',
    'gps:11',
    'pair:12:14',
    'break:12',
    'share:12:2',
    'request:1',
  ]);
  assert.deepEqual(rendered(result), [
    `Speedhunt on Anna (Player 1) | Ping 2 of 5 · Live to hunters, players and supporters · Until ${clock(8)}`,
    `Dora (Supporter 2) live to hunters | Until ${clock(15)} · Outside the playing field`,
    `Anna (Player 1) and Ben (Player 2) too close | Circle at ${clock(2)}`,
    `Ben (Player 2) outside the playing field | Since ${clock(-1)} · Live ping to hunters at ${clock(20)}`,
    '1 proximity circle on the map | 2 players',
    'Anna (Player 1): no GPS position',
    'Ben (Player 2) and Dora (Supporter 2) too close | Countdown paused with 0:45 left',
    `Ben (Player 2) on break until ${clock(30)}`,
    'Ben (Player 2) live to supporters | Lost',
    'Live ping on Anna (Player 1) – waiting for approval',
  ]);
  assert.deepEqual(
    result.rows.map((row) => row.severity),
    ['red', 'red', 'orange', 'orange', 'orange', 'orange', 'orange', 'green', 'blue', 'blue'],
  );
  assert.equal(byId(result, 'pair:11:12').deadline, iso(2));
  assert.equal(byId(result, 'outside:12').deadline, iso(20));
  assert.equal(
    nowInfoText(t, result.info),
    `3 of 4 in game · next Silenthunt-Ping ${clock(25)} (25:00)`,
  );

  // S2 shows once no geofence live ping covers it; stale GPS with its fix time; an overdue pair.
  const status = spectatorStatus();
  status.liveShares = [];
  status.monitoring = [
    { memberId: 14, outsideSince: iso(-4) },
    { memberId: 12, location: 'stale', lastFixAt: iso(-30) },
  ];
  status.proximity = [{ memberIds: [12, 14], phase: 'overdue' }];
  const later = spectator(status, { circles: [], requests: [] });
  assert.equal(
    textOf(later, 'outside:14'),
    `Dora (Supporter 2) outside the playing field | Since ${clock(-4)}`,
  );
  assert.equal(textOf(later, 'gps:12'), `Ben (Player 2): no fresh GPS since ${clock(-30)}`);
  assert.equal(
    textOf(later, 'pair:12:14'),
    'Ben (Player 2) and Dora (Supporter 2) too close | Countdown over',
  );
  // Without the share the speedhunt row names no audiences.
  assert.equal(
    textOf(later, 'speedhunt:11'),
    `Speedhunt on Anna (Player 1) | Ping 2 of 5 · Live until ${clock(8)}`,
  );
});

test("spectators see a member's streams with one source, timer and reason as one row", () => {
  const status = spectatorStatus();
  const share = (memberId, name, audience, changes = {}) => ({
    memberId,
    name,
    source: 'manual',
    endsAt: iso(20),
    reason: 'Lost',
    audiences: [audience],
    ...changes,
  });
  status.liveShares = [
    share(12, 'Ben', 'players'),
    share(12, 'Ben', 'supporters'),
    share(14, 'Dora', 'hunters', { source: 'geofence', endsAt: undefined, reason: undefined }),
    share(14, 'Dora', 'players', { endsAt: iso(10), reason: undefined }),
    share(14, 'Dora', 'supporters', { endsAt: iso(25), reason: undefined }),
  ];
  const result = spectator(status, { circles: [], requests: [] });
  const shares = result.rows.filter((row) => row.id.startsWith('share:'));
  assert.deepEqual(
    shares.map((row) => [row.id, row.severity]),
    [
      ['share:14:1', 'red'],
      ['share:14:2', 'blue'],
      ['share:12:0', 'blue'],
      ['share:14:3', 'blue'],
    ],
  );
  assert.deepEqual(
    shares.map((row) => textOf(result, row.id)),
    [
      'Dora (Supporter 2) live to hunters | Outside the playing field',
      `Dora (Supporter 2) live to players | Until ${clock(10)} · Manual live tracking`,
      `Ben (Player 2) live to players and supporters | Until ${clock(20)} · Lost`,
      `Dora (Supporter 2) live to supporters | Until ${clock(25)} · Manual live tracking`,
    ],
  );
  // Dora's geofence stream to the hunters stands for her being outside (no S2 row).
  assert.equal(byId(result, 'outside:14'), undefined);
});

test('passed deadlines show as due until the next status read replaces the row', () => {
  const status = playerStatus({
    break: { active: true, startedAt: iso(-10), endsAt: iso(1) },
    monitoring: { outsideSince: iso(-4), liveAt: iso(1) },
    proximity: [{ memberId: 41, name: 'Ben', phase: 'close', deadline: iso(1) }],
  });
  const before = player(status);
  assert.deepEqual(
    before.rows.map((row) => row.remainingMs),
    [60000, 60000, 60000],
  );
  const after = player(status, { now: NOW + 5 * 60000 });
  assert.deepEqual(ids(after), ids(before));
  assert.deepEqual(
    after.rows.map((row) => row.remainingMs),
    [0, 0, 0],
  );
  // The server clock decides: this device is a minute behind.
  assert.deepEqual(
    player(status, { now: NOW - 30000, offsetMs: 60000 }).rows.map((row) => row.remainingMs),
    [30000, 30000, 30000],
  );

  // The info line counts down to the next ping and moves on once it has passed.
  const timetable = [
    { entryId: 1, scheduledAt: iso(1), memberId: 40, state: 'scheduled' },
    { entryId: 2, scheduledAt: iso(30), memberId: 40, state: 'scheduled' },
  ];
  const quiet = playerStatus();
  assert.equal(
    nowInfoText(t, player(quiet, { timetable, now: NOW + 30000 }).info),
    `Next: your Silenthunt-Ping ${clock(1)} (0:30)`,
  );
  assert.equal(
    nowInfoText(t, player(quiet, { timetable, now: NOW + 2 * 60000 }).info),
    `Next: your Silenthunt-Ping ${clock(30)} (28:00)`,
  );
  // Nothing upcoming, or the game stopped: no info line.
  assert.equal(player(quiet).info, null);
  assert.equal(player(quiet, { timetable, running: false }).info, null);
  // A planned break that is due starts as soon as possible.
  assert.equal(
    nowInfoText(
      t,
      player(
        playerStatus({
          plannedBreaks: [{ breakId: 3, reservationId: 4, startsAt: iso(-1), state: 'waiting' }],
        }),
      ).info,
    ),
    'Next: break as soon as possible',
  );
});

test('the announced playing field leads the info line with a countdown while the game runs', () => {
  const nextField = { name: 'Zone 2', activeAt: iso(42) };
  const english = `playing field changes at ${clock(42)} (42:00)`;
  const germanT = gameTranslator((key) => de[key] ?? key);

  const result = player(playerStatus({ nextField }));
  assert.equal(nowInfoText(t, result.info), `Next: ${english}`);
  assert.equal(
    nowInfoText(germanT, result.info),
    `Als Nächstes: neues Spielfeld um ${clock(42)} (42:00)`,
  );

  // With the member's next ping it is one line.
  const timetable = [{ entryId: 1, scheduledAt: iso(45), memberId: 40, state: 'scheduled' }];
  const both = player(playerStatus({ nextField }), { timetable });
  assert.equal(
    nowInfoText(t, both.info),
    `Next: ${english} · your Silenthunt-Ping ${clock(45)} (45:00)`,
  );

  // Hunters have it in their summary line; the server's clock drives the countdown.
  const hunters = nowRows({
    role: 'hunter',
    memberId: 50,
    status: { participants: [], nextField },
    running: true,
    offsetMs: 60000,
    now: NOW,
  });
  assert.equal(nowInfoText(t, hunters.info), `playing field changes at ${clock(42)} (41:00)`);

  // Nothing while the game is stopped, once the time is reached, or without a valid time.
  assert.equal(player(playerStatus({ nextField }), { running: false }).info, null);
  assert.equal(player(playerStatus({ nextField }), { now: NOW + 42 * 60000 }).info, null);
  for (const invalid of [null, {}, { name: 'Zone 2' }, { name: 'Zone 2', activeAt: 'soon' }]) {
    assert.equal(player(playerStatus({ nextField: invalid })).info, null);
  }
});

test('missing or invalid fields are ignored', () => {
  assert.deepEqual(player(null), { caught: false, rows: [], visible: [], hidden: 0, info: null });
  assert.deepEqual(nowRows(), { caught: false, rows: [], visible: [], hidden: 0, info: null });
  assert.deepEqual(nowRows({ role: 'operator', status: {} }).rows, []);
  // A status from before the panel's fields (or without them) has no rows.
  assert.deepEqual(player({ speedhunt: { active: false }, break: { active: false } }).rows, []);

  const result = player(
    playerStatus({
      speedhunt: { active: 'true', pingCount: 3 },
      break: { active: true, endsAt: 'later' },
      live: [
        null,
        { source: 'manual' },
        { source: 'manual', audiences: ['robots'] },
        { source: 'speedhunt', audiences: ['hunters'] },
        {
          source: 'manual',
          audiences: ['hunters', 'hunters', 'robots'],
          endsAt: 'soon',
          reason: ' ',
        },
      ],
      hunterPositions: 'yes',
      receiving: [
        { memberId: 0, source: 'manual' },
        { memberId: 41, source: 'manual', endsAt: 5 },
      ],
      proximity: [
        { memberId: -1, phase: 'close' },
        { memberId: 41, phase: 'near' },
        { memberId: 42, phase: 'paused', remainingSeconds: -3 },
        { memberId: 41, phase: 'close', deadline: 'soon' },
      ],
      exposed: 'true',
      monitoring: { outsideSince: 'yesterday', location: 'unknown', liveAt: iso(1) },
    }),
  );
  assert.deepEqual(rendered(result), [
    'Your live location goes to hunters | Manual live tracking',
    'Too close to Carla (Player 2) | Countdown paused',
    "Too close to Ben (Supporter 1) | You can see each other's tracker.",
    'On break – protected',
    'You receive the live location of Ben (Supporter 1) | Manual live tracking',
  ]);
  assert.equal(
    result.rows.every((row) => row.deadline === null && row.remainingMs === null),
    true,
  );
  assert.deepEqual(player(playerStatus({ live: 'x', proximity: {}, receiving: 7 })).rows, []);
  // A monitoring row with only a stale location and no fix time.
  assert.deepEqual(rendered(player(playerStatus({ monitoring: { location: 'stale' } }))), [
    'No fresh GPS | Your last known location keeps counting.',
  ]);
  assert.deepEqual(rendered(player(playerStatus({ monitoring: { location: 'missing' } }))), [
    'No GPS position | Proximity checks wait for your first location in this game.',
  ]);
  // Its time is of a location from before the game, maybe from another day: it is not shown.
  assert.deepEqual(
    rendered(
      player(playerStatus({ monitoring: { location: 'missing', lastFixAt: iso(-20 * 60) } })),
    ),
    ['No GPS position | Proximity checks wait for your first location in this game.'],
  );

  const status = spectatorStatus();
  status.participants.push({ memberId: 'x' }, null);
  status.liveShares.push(
    { memberId: 11, name: ' ' },
    { memberId: 12, name: 'Ben', endsAt: 'soon' },
  );
  status.monitoring = 'none';
  status.proximity = [
    { memberIds: ['11', '12'], phase: 'close' },
    { memberIds: [11, 11], phase: 'close' },
  ];
  const sessionResult = spectator(status, {
    circles: [{ id: 'bad' }],
    requests: [null, { id: 'x' }],
  });
  assert.deepEqual(ids(sessionResult), ['speedhunt:11', 'share:14:1', 'break:12', 'share:12:2']);
  // A spectator's share without audiences reaches nobody they could name.
  const silent = spectatorStatus();
  silent.liveShares = [{ memberId: 14, name: 'Dora', source: 'manual' }];
  assert.equal(byId(spectator(silent), 'share:14:0'), undefined);
});

test('live shares keep valid entries; a passed deadline stays until the next status read', () => {
  const always = { memberId: 11, name: 'Player 1' };
  const timed = { memberId: 12, name: 'Player 2', endsAt: iso(-1), source: 'manual', reason: 'x' };
  assert.deepEqual(
    liveSharesView({
      liveShares: [
        always,
        timed,
        { ...timed, endsAt: 'invalid' },
        { ...always, memberId: 0 },
        { ...always, name: '' },
        null,
      ],
    }),
    [
      { ...always, endsAt: null, source: undefined, reason: null, audiences: [] },
      { ...timed, audiences: [] },
    ],
  );
  assert.deepEqual(liveSharesView({ liveShares: 'x' }), []);
  assert.deepEqual(liveSharesView(null), []);
  assert.deepEqual(
    liveSharesView({
      liveShares: [{ ...always, audiences: ['supporters', 'hunters', 'robots'] }],
    })[0].audiences,
    ['hunters', 'supporters'],
  );
  // A member's streams that share source, deadline and reason merge, their audiences in the server's order.
  assert.deepEqual(
    liveSharesView({
      liveShares: [
        { ...timed, audiences: ['supporters'] },
        { ...timed, audiences: ['hunters'] },
        { ...timed, reason: 'y', audiences: ['players'] },
        { ...timed, memberId: 13, audiences: ['players'] },
      ],
    }).map((share) => [share.memberId, share.reason, share.audiences]),
    [
      [12, 'x', ['hunters', 'supporters']],
      [12, 'y', ['players']],
      [13, 'x', ['players']],
    ],
  );
});

test('hunter proximity joker: an active row with radius and deadline, paused by reason (players, supporters)', () => {
  const active = {
    active: true,
    startedAt: iso(-3),
    endsAt: iso(12),
    radiusMeters: 150,
    watching: true,
  };
  for (const role of ['player', 'supporter']) {
    const result = nowRows({
      role,
      memberId: 40,
      status: playerStatus({ hunterProximity: active }),
      running: true,
      offsetMs: 0,
      now: NOW,
    });
    assert.deepEqual(ids(result), ['hunterProximity']);
    assert.equal(
      textOf(result, 'hunterProximity'),
      `Hunters proximity on · within 150 m · until ${clock(12)}`,
    );
    assert.equal(byId(result, 'hunterProximity').severity, 'green');
    assert.equal(byId(result, 'hunterProximity').icon, 'radar');
    assert.equal(byId(result, 'hunterProximity').deadline, iso(12));
    assert.equal(byId(result, 'hunterProximity').remainingMs, 12 * 60000);
  }
  for (const [pausedReason, detail] of [
    ['gameStopped', 'Paused: the game is stopped'],
    ['noController', 'Paused: game control is offline'],
    ['ownGps', 'Paused: no location from you yet'],
    ['unknown', 'Paused'],
  ]) {
    const result = player(
      playerStatus({ hunterProximity: { ...active, watching: false, pausedReason } }),
    );
    assert.equal(
      textOf(result, 'hunterProximity'),
      `Hunters proximity on · within 150 m · until ${clock(12)} | ${detail}`,
    );
    assert.equal(byId(result, 'hunterProximity').severity, 'orange');
  }
  // The group name fills the placeholder; an inactive joker and a missing field show nothing.
  const named = gameTranslator(text, { hunter: 'Tschugger' });
  assert.equal(
    nowText(named, byId(player(playerStatus({ hunterProximity: active })), 'hunterProximity'))
      .title,
    `Tschugger proximity on · within 150 m · until ${clock(12)}`,
  );
  assert.deepEqual(ids(player(playerStatus({ hunterProximity: { active: false } }))), []);
  assert.deepEqual(ids(player(playerStatus())), []);
  // A deadline that passed before the status read ends it: the row shows as due.
  const ending = player(playerStatus({ hunterProximity: { ...active, endsAt: iso(-1) } }));
  assert.equal(byId(ending, 'hunterProximity').remainingMs, 0);
  // A caught participant sees only that they are caught.
  const caught = player(
    playerStatus({
      hunterProximity: active,
      participantOverview: overview.map((item) =>
        item.memberId === 40 ? { ...item, caught: true } : item,
      ),
    }),
  );
  assert.deepEqual(ids(caught), ['caught']);
});

test('hunter proximity joker: only an explicit watching counts; missing fields still show a row', () => {
  const base = { active: true, endsAt: iso(12), radiusMeters: 150 };
  // watching missing: paused, with the generic text
  const missing = player(playerStatus({ hunterProximity: base }));
  assert.equal(byId(missing, 'hunterProximity').severity, 'orange');
  assert.equal(
    textOf(missing, 'hunterProximity'),
    `Hunters proximity on · within 150 m · until ${clock(12)} | Paused`,
  );
  // watching not exactly true, and an unknown or missing reason: generic text too
  for (const changes of [
    { watching: 'yes' },
    { watching: false, pausedReason: 'somethingNew' },
    { watching: false },
  ]) {
    const result = player(playerStatus({ hunterProximity: { ...base, ...changes } }));
    assert.equal(byId(result, 'hunterProximity').severity, 'orange');
    assert.match(textOf(result, 'hunterProximity'), / \| Paused$/);
  }
  // no end time: the row stays, without a time and without a countdown
  const open = player(
    playerStatus({ hunterProximity: { active: true, radiusMeters: 150, watching: true } }),
  );
  assert.equal(textOf(open, 'hunterProximity'), 'Hunters proximity on · within 150 m');
  assert.equal(byId(open, 'hunterProximity').deadline, null);
  assert.equal(byId(open, 'hunterProximity').remainingMs, null);
  // neither radius nor end time
  const bare = player(playerStatus({ hunterProximity: { active: true, watching: true } }));
  assert.equal(textOf(bare, 'hunterProximity'), 'Hunters proximity on');
  // spectators: a holder without an end time is listed, one that does not say it watches is not watching
  const status = {
    ...spectatorStatus(),
    hunterProximity: [{ memberId: 11, radiusMeters: 60 }],
  };
  const result = spectator(status, { circles: [], requests: [] });
  assert.equal(
    textOf(result, 'hunterProximity:11'),
    'Anna (Player 1): proximity joker on · within 60 m | Not watching',
  );
});

test('hunter proximity joker: hunters inside replace the plain row with a red row, the end stays as the countdown', () => {
  const joker = {
    active: true,
    startedAt: iso(-3),
    endsAt: iso(12),
    radiusMeters: 250,
    watching: true,
  };
  const inside = (changes) =>
    player(playerStatus({ hunterProximity: { ...joker, huntersInside: 1, ...changes } }));
  const named = gameTranslator(text, { hunter: 'Tschugger' });
  const german = gameTranslator(
    (key) => {
      usedKeys.add(key);
      return de[key] ?? key;
    },
    { hunter: 'Tschugger' },
  );
  const one = inside({ huntersInsideSince: iso(-7) });
  // One row: the plain "on" row is replaced, not joined.
  assert.deepEqual(ids(one), ['hunterProximity']);
  assert.equal(byId(one, 'hunterProximity').severity, 'red');
  assert.equal(byId(one, 'hunterProximity').deadline, iso(12));
  assert.equal(byId(one, 'hunterProximity').remainingMs, 12 * 60000);
  assert.equal(
    nowText(named, byId(one, 'hunterProximity')).title,
    `1 Tschugger within 250 m of you · since ${clock(-7)}`,
  );
  assert.equal(
    nowText(german, byId(one, 'hunterProximity')).title,
    `1 Tschugger im Umkreis von 250 m · seit ${clock(-7)}`,
  );
  // Group name for every count; the role word without one (singular and plural).
  const two = inside({ huntersInside: 2, huntersInsideSince: iso(-1) });
  assert.equal(
    nowText(named, byId(two, 'hunterProximity')).title,
    `2 Tschugger within 250 m of you · since ${clock(-1)}`,
  );
  assert.equal(textOf(one, 'hunterProximity'), `1 hunter within 250 m of you · since ${clock(-7)}`);
  assert.equal(
    textOf(two, 'hunterProximity'),
    `2 hunters within 250 m of you · since ${clock(-1)}`,
  );
  // Without a start time or radius the row says what it can.
  assert.equal(textOf(inside({}), 'hunterProximity'), '1 hunter within 250 m of you');
  assert.equal(
    textOf(inside({ radiusMeters: null, huntersInsideSince: iso(-7) }), 'hunterProximity'),
    `1 hunter close to you · since ${clock(-7)}`,
  );
  // It sorts above other rows (a green break, an orange row).
  const mixed = player(
    playerStatus({
      break: { active: true, startedAt: iso(-5), endsAt: iso(20) },
      hunterProximity: { ...joker, huntersInside: 1 },
    }),
  );
  assert.deepEqual(ids(mixed), ['hunterProximity', 'break']);
  // 0, missing, invalid, or a joker that is not watching: the existing rows.
  for (const changes of [
    { huntersInside: 0 },
    { huntersInside: undefined },
    { huntersInside: null },
    { huntersInside: -1 },
    { huntersInside: '2' },
    { watching: false, pausedReason: 'ownGps' },
  ]) {
    const result = player(
      playerStatus({ hunterProximity: { ...joker, huntersInside: 1, ...changes } }),
    );
    assert.match(
      textOf(result, 'hunterProximity'),
      /^Hunters proximity on · within 250 m · until /,
    );
    assert.notEqual(byId(result, 'hunterProximity').severity, 'red');
  }
  // A caught participant sees only that they are caught.
  const caught = player(
    playerStatus({
      hunterProximity: { ...joker, huntersInside: 1 },
      participantOverview: overview.map((item) =>
        item.memberId === 40 ? { ...item, caught: true } : item,
      ),
    }),
  );
  assert.deepEqual(ids(caught), ['caught']);
});

test('hunter proximity joker: a spectator sees how many hunters are inside, hunters see nothing', () => {
  const list = [
    {
      memberId: 11,
      endsAt: iso(14),
      radiusMeters: 250,
      watching: true,
      huntersInside: 2,
      huntersInsideSince: iso(-2),
    },
    { memberId: 12, endsAt: iso(9), radiusMeters: 80, watching: true, huntersInside: 0 },
    { memberId: 13, endsAt: iso(9), radiusMeters: 80, watching: true },
  ];
  const result = spectator(
    { ...spectatorStatus(), hunterProximity: list },
    { circles: [], requests: [] },
  );
  assert.equal(textOf(result, 'hunterProximity:11'), 'Anna (Player 1): 2 hunters within 250 m');
  assert.equal(byId(result, 'hunterProximity:11').severity, 'red');
  assert.equal(byId(result, 'hunterProximity:11').remainingMs, 14 * 60000);
  assert.equal(
    nowText(gameTranslator(text, { hunter: 'Tschugger' }), byId(result, 'hunterProximity:11'))
      .title,
    'Anna (Player 1): 2 Tschugger within 250 m',
  );
  for (const id of ['hunterProximity:12', 'hunterProximity:13']) {
    if (byId(result, id)) assert.match(textOf(result, id), /proximity joker on/);
  }
  const hunters = hunter({ ...hunterStatus(), hunterProximity: list });
  assert.deepEqual(
    ids(hunters).filter((id) => id.startsWith('hunterProximity')),
    [],
  );
});

test('hunter proximity joker: one spectator row per holder, nothing for hunters', () => {
  const list = [
    { memberId: 11, startedAt: iso(-1), endsAt: iso(14), radiusMeters: 150, watching: true },
    { memberId: 12, startedAt: iso(-1), endsAt: iso(9), radiusMeters: 80, watching: false },
  ];
  const status = { ...spectatorStatus(), hunterProximity: list };
  const result = spectator(status, { circles: [], requests: [] });
  assert.equal(
    textOf(result, 'hunterProximity:11'),
    `Anna (Player 1): proximity joker on · within 150 m · until ${clock(14)}`,
  );
  assert.equal(
    textOf(result, 'hunterProximity:12'),
    `Ben (Player 2): proximity joker on · within 80 m · until ${clock(9)} | Not watching`,
  );
  assert.equal(byId(result, 'hunterProximity:11').severity, 'green');
  assert.equal(byId(result, 'hunterProximity:12').severity, 'orange');
  assert.equal(byId(result, 'hunterProximity:12').remainingMs, 9 * 60000);
  assert.deepEqual(
    ids(spectator({ ...spectatorStatus(), hunterProximity: [] })).filter((id) =>
      id.startsWith('hunterProximity'),
    ),
    [],
  );
  // Hunters never get the rows, even if a status named the joker.
  const hunters = hunter({ ...hunterStatus(), hunterProximity: list });
  assert.deepEqual(
    ids(hunters).filter((id) => id.startsWith('hunterProximity')),
    [],
  );
});

test('the GPS row names no effect on the checks while the game is stopped', () => {
  for (const [location, title] of [
    ['stale', 'No fresh GPS'],
    ['missing', 'No GPS position'],
  ]) {
    const result = nowRows({
      role: 'player',
      memberId: 40,
      status: playerStatus({ monitoring: { location } }),
      running: false,
      offsetMs: 0,
      now: NOW,
    });
    assert.deepEqual(rendered(result), [title]);
  }
});

test('hunter proximity joker: old locations add a warning and the row is not green', () => {
  const joker = { active: true, radiusMeters: 250, watching: true };
  const german = gameTranslator((key) => de[key] ?? key, { hunter: 'Tschugger' });
  const held = {
    own: 'May be wrong: your last location is old',
    hunters: 'May be wrong: not all locations of the hunters are up to date',
    both: 'May be wrong: your last location is old and not all locations of the hunters are up to date',
  };
  const watched = {
    own: 'May be wrong: the last location of Anna (Player 1) is old',
    hunters: held.hunters,
    both: 'May be wrong: the last location of Anna (Player 1) is old and not all locations of the hunters are up to date',
  };
  for (const outdated of ['own', 'hunters', 'both']) {
    for (const huntersInside of [0, 2]) {
      const value = { ...joker, outdated, huntersInside };
      const severity = huntersInside ? 'red' : 'orange';
      const holder = player(playerStatus({ hunterProximity: value }));
      const row = byId(holder, 'hunterProximity');
      assert.equal(row.severity, severity);
      assert.equal(nowText(t, row).detail, held[outdated]);
      assert.match(nowText(t, row).title, huntersInside ? /^2 hunters within/ : /proximity on/);
      assert.doesNotMatch(nowText(german, row).detail, /\{/);
      const seen = spectator(
        { ...spectatorStatus(), hunterProximity: [{ memberId: 11, ...value }] },
        { circles: [], requests: [] },
      );
      const entry = byId(seen, 'hunterProximity:11');
      assert.equal(entry.severity, severity);
      assert.equal(nowText(t, entry).detail, watched[outdated]);
    }
  }
  assert.equal(
    nowText(
      german,
      byId(
        player(playerStatus({ hunterProximity: { ...joker, outdated: 'hunters' } })),
        'hunterProximity',
      ),
    ).detail,
    'Eventuell falsch: nicht alle Standorte der Tschugger sind aktuell',
  );
});

const openRide = (changes = {}, extra = {}) => ({
  transport: {
    gameSessionId: 3,
    memberId: 40,
    role: 'player',
    serverTime: iso(0),
    running: true,
    types: [{ type: 'publicTransport', unit: 'stations', onExceeded: 'automatic' }],
    members: [
      {
        memberId: 40,
        name: 'Me',
        role: 'player',
        number: 1,
        totals: [{ type: 'publicTransport', unit: 'stations', allowed: 9, used: 4 }],
        entries: [
          {
            id: 7,
            type: 'publicTransport',
            enteredAt: iso(-5),
            leftAt: null,
            stations: 4,
            countedSeconds: 300,
            ...changes,
          },
        ],
      },
    ],
    ...extra,
  },
});

test('the open ride is a row: blue, orange without stations, red above the limit', () => {
  let result = player(playerStatus(), openRide());
  assert.deepEqual(ids(result), ['transport:7']);
  assert.equal(byId(result, 'transport:7').severity, 'blue');
  assert.equal(byId(result, 'transport:7').icon, 'publicTransport');
  assert.equal(byId(result, 'transport:7').deadline, null);
  assert.equal(
    textOf(result, 'transport:7'),
    `Public transport since ${clock(-5)} | 4 of 9 stations`,
  );
  result = player(playerStatus(), openRide({ stations: null }));
  assert.equal(byId(result, 'transport:7').severity, 'orange');
  assert.match(textOf(result, 'transport:7'), /4 of 9 stations · Stations missing$/);
  result = player(playerStatus(), openRide({ overFrom: iso(-5) }));
  assert.equal(byId(result, 'transport:7').severity, 'red');
  // Finished entries, no answer and an unreadable one add no row.
  assert.deepEqual(ids(player(playerStatus(), openRide({ leftAt: iso(-1) }))), []);
  assert.deepEqual(ids(player(playerStatus(), { transport: null })), []);
  assert.deepEqual(ids(player(playerStatus(), { transport: {} })), []);
});

test('time in a building counts down: orange in the last two minutes, red when it is up', () => {
  const building = (seconds, extra = {}) =>
    player(playerStatus(), {
      ...openRide(
        { type: 'building', stations: null, timeLimitAt: iso(3) },
        {
          types: [{ type: 'building', unit: 'minutes', onExceeded: 'operator' }],
          members: [
            {
              memberId: 40,
              name: 'Me',
              totals: [{ type: 'building', unit: 'minutes', allowed: 1800, used: 1620 }],
              entries: [
                {
                  id: 7,
                  type: 'building',
                  enteredAt: iso(-5),
                  leftAt: null,
                  countedSeconds: 300,
                  timeLimitAt: iso(3),
                },
              ],
            },
          ],
          ...extra,
        },
      ),
      now: NOW + seconds * 1000,
    });
  let result = building(59);
  assert.equal(byId(result, 'transport:7').severity, 'blue');
  assert.equal(byId(result, 'transport:7').deadline, iso(3));
  assert.equal(byId(result, 'transport:7').remainingMs, 121000);
  assert.equal(textOf(result, 'transport:7'), `Building since ${clock(-5)} | 27 of 30 min`);
  result = building(60);
  assert.equal(byId(result, 'transport:7').severity, 'orange');
  result = building(180);
  assert.equal(byId(result, 'transport:7').severity, 'red');
  assert.equal(byId(result, 'transport:7').remainingMs, null);
  assert.match(textOf(result, 'transport:7'), /31 of 30 min · Time is up$/);
  result = building(600, { running: false });
  assert.equal(byId(result, 'transport:7').severity, 'blue');
  assert.equal(byId(result, 'transport:7').deadline, null);
  assert.match(textOf(result, 'transport:7'), /27 of 30 min · Time is paused while/);
});

test('each penalty is a red row with its cause and end', () => {
  const penalty = (changes) => ({ source: 'penalty', audiences: ['hunters'], ...changes });
  const result = player(
    playerStatus({
      live: [
        penalty({
          penaltyType: 'publicTransport',
          penaltyUnit: 'stations',
          penaltyScope: 'game',
          endsAt: iso(8),
        }),
        penalty({ penaltyType: 'building', penaltyUnit: 'minutes', penaltyScope: 'visit' }),
        penalty({ penaltyType: 'building', penaltyUnit: 'minutes', penaltyScope: 'game' }),
        penalty({ penaltyType: 'taxi', penaltyUnit: 'rides', penaltyScope: 'game' }),
        { source: 'manual', audiences: ['hunters'], endsAt: null, reason: 'Practice' },
      ],
    }),
  );
  assert.deepEqual(ids(result), ['penalty:0', 'penalty:1', 'penalty:2', 'penalty:3', 'live:0']);
  assert.ok(result.rows.every((row) => row.severity === 'red'));
  assert.equal(byId(result, 'penalty:0').remainingMs, 8 * 60000);
  assert.deepEqual(rendered(result).slice(0, 4), [
    `Penalty: hunters see your live location | Public transport: too many stations · Until ${clock(8)}`,
    'Penalty: hunters see your live location | Building: your time for this visit is up · Ends when you leave.',
    'Penalty: hunters see your live location | Building: your time is up · Ends when you leave.',
    'Penalty: hunters see your live location | Taxi: too many rides · Ends when you leave.',
  ]);
  // Without its details the row still warns.
  const bare = player(playerStatus({ live: [{ source: 'penalty' }] }));
  assert.deepEqual(rendered(bare), [
    'Penalty: hunters see your live location | Ends when you leave.',
  ]);
});

test('a break does not hide a penalty, unless it protects from it', () => {
  const pause = { active: true, startedAt: iso(-5), endsAt: iso(12) };
  const live = (audiences) => [
    {
      source: 'penalty',
      penaltyType: 'building',
      penaltyUnit: 'minutes',
      penaltyScope: 'game',
      audiences,
    },
  ];
  let result = player(playerStatus({ break: pause, live: live(['hunters']) }));
  assert.deepEqual(rendered(result), [
    'On break, but hunters see your live location | Building: your time is up · Ends when you leave.',
    `On break until ${clock(12)} – protected from everything but the penalty`,
  ]);
  result = player(playerStatus({ break: { active: true }, live: live(['hunters']) }));
  assert.equal(textOf(result, 'break'), 'On break – protected from everything but the penalty');
  result = player(playerStatus({ break: pause, live: live([]) }));
  assert.deepEqual(rendered(result), [`On break – protected until ${clock(12)}`]);
});

test('hunters and spectators see a penalty as a live share of its own, also during a break', () => {
  const participants = [
    {
      memberId: 40,
      role: 'player',
      number: 1,
      name: 'Anna',
      caught: false,
      speedhunt: {},
      break: { active: true, startedAt: iso(-5), endsAt: iso(5) },
    },
  ];
  const share = (changes) => ({
    memberId: 40,
    name: 'Anna',
    source: 'penalty',
    penaltyType: 'publicTransport',
    reason: 'Penalty: public transport',
    ...changes,
  });
  const hunter = nowRows({
    role: 'hunter',
    memberId: 50,
    status: {
      participants,
      liveShares: [
        share(),
        share({ penaltyType: 'building', reason: 'Penalty: building' }),
        share({ source: 'manual', penaltyType: undefined, reason: 'Practice', endsAt: iso(3) }),
      ],
    },
    running: true,
    now: NOW,
  });
  assert.deepEqual(rendered(hunter), [
    `Anna live to hunters | Until ${clock(3)} · Practice`,
    'Anna live to hunters | Penalty: public transport',
    'Anna live to hunters | Penalty: building',
    `Anna on break until ${clock(5)}`,
  ]);
  const spectator = nowRows({
    role: 'spectator',
    memberId: 60,
    status: { participants, liveShares: [share({ audiences: ['hunters'] })] },
    running: true,
    now: NOW,
    ...openRide(),
  });
  assert.deepEqual(rendered(spectator), [
    'Anna (Player 1) live to hunters | Penalty: public transport',
    `Anna (Player 1) on break until ${clock(5)}`,
  ]);
});

test('every text the rows use exists in English and German', () => {
  // The panel's own texts, which the rows above do not render.
  for (const key of [
    'gameNowTitle',
    'gameNowEmpty',
    'gameNowEmptySession',
    'gameNowDue',
    'gameNowShowMore',
    'gameNowShowLess',
  ]) {
    usedKeys.add(key);
  }
  assert.ok(usedKeys.size > 40);
  for (const key of usedKeys) {
    assert.equal(typeof en[key], 'string', `en: ${key}`);
    assert.equal(typeof de[key], 'string', `de: ${key}`);
    // A group placeholder may start a sentence in one language only: {Hunters} and {hunters} are the same.
    const placeholders = (text) =>
      [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1].toLowerCase()).sort();
    assert.deepEqual(placeholders(de[key]), placeholders(en[key]), `placeholders of ${key}`);
  }
});

test('the own old location is the one of the monitoring row, stale or missing', () => {
  const lastFixAt = iso(-5);
  assert.deepEqual(ownOldLocation({ status: { monitoring: { location: 'stale', lastFixAt } } }), {
    since: lastFixAt,
  });
  assert.deepEqual(ownOldLocation({ status: { monitoring: { location: 'missing' } } }), {
    since: null,
  });
  assert.equal(ownOldLocation({ status: { monitoring: { outsideSince: iso(-1) } } }), null);
  assert.equal(ownOldLocation({ status: {} }), null);
  assert.equal(ownOldLocation(null), null);
});

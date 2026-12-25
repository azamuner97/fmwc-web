import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gameTranslator, liveShareReason } from './gameText.js';
import { formatClock } from './gameView.js';
import {
  TRANSPORT_TYPES,
  amountText,
  amountView,
  enterBlockedReason,
  enterPreview,
  enterRequest,
  enterTime,
  entryLabel,
  leaveRequest,
  leaveTime,
  newClientKey,
  newerTransport,
  parseStations,
  previewText,
  readsTransport,
  refusalOf,
  refusalText,
  stationsInput,
  stationsPreview,
  stationsRequest,
  transportMembersView,
  transportView,
  validGameTransport,
} from './transportView.js';

const locale = (name) =>
  JSON.parse(readFileSync(new URL(`../resources/l10n/${name}.json`, import.meta.url), 'utf8'));
const en = locale('en');
const de = locale('de');
const groups = { hunter: 'Tschugger' };
const t = gameTranslator((key) => en[key] ?? key, groups);
const tDe = gameTranslator((key) => de[key] ?? key, groups);

const NOW = Date.parse('2026-12-24T14:00:00Z');
const iso = (minutes, seconds = 0) =>
  new Date(NOW + minutes * 60000 + seconds * 1000).toISOString();

const entry = (changes = {}) => ({
  id: 7,
  memberId: 40,
  type: 'publicTransport',
  enteredAt: iso(-20),
  leftAt: iso(-10),
  stations: 4,
  countedSeconds: 600,
  timeLimitAt: null,
  overFrom: null,
  createdBy: 'member',
  changedBy: null,
  changedAt: null,
  revision: 1,
  ...changes,
});

const total = (type, unit, changes = {}) => ({
  memberId: 40,
  type,
  unit,
  limit: null,
  jokers: 0,
  allowed: null,
  used: 0,
  left: null,
  visitLimit: null,
  over: false,
  rides: 0,
  stations: 0,
  missingStations: 0,
  countedSeconds: 0,
  ...changes,
});

const stationsType = { type: 'publicTransport', unit: 'stations', onExceeded: 'automatic' };
const transport = ({ types = [], totals = [], entries = [], ...changes } = {}) => ({
  gameSessionId: 3,
  memberId: 40,
  role: 'player',
  serverTime: iso(0),
  running: true,
  types,
  members: [{ memberId: 40, name: 'Anna', role: 'player', number: 1, totals, entries }],
  ...changes,
});
const view = (value, seconds = 0, offsetMs = 0) =>
  transportView(transport(value), offsetMs, NOW + seconds * 1000);
const amountOf = (item) => amountText(t, item.total.amount);

test('only players, supporters and spectators read rides', () => {
  assert.deepEqual(['player', 'supporter', 'spectator', 'hunter'].map(readsTransport), [
    true,
    true,
    true,
    false,
  ]);
});

test('answers are checked before they are used', () => {
  assert.ok(validGameTransport(transport()));
  for (const invalid of [
    null,
    {},
    transport({ serverTime: 'x' }),
    transport({ running: null }),
    { ...transport(), types: null },
    { ...transport(), members: undefined },
    { ...transport(), gameSessionId: 0 },
    { ...transport(), memberId: null },
  ]) {
    assert.equal(validGameTransport(invalid), false);
  }
});

test('an answer older than the shown one never replaces it, except for another member', () => {
  const stored = transport({ serverTime: iso(1) });
  const older = transport({ serverTime: iso(0) });
  const newer = transport({ serverTime: iso(2) });
  assert.equal(newerTransport(stored, older), stored);
  assert.equal(newerTransport(stored, newer), newer);
  assert.equal(newerTransport(null, older), older);
  assert.equal(newerTransport(stored, null), null);
  const other = transport({ serverTime: iso(0), gameSessionId: 4 });
  assert.equal(newerTransport(stored, other), other);
});

test('nothing is shown without an active type and without an entry', () => {
  assert.equal(transportView(null, 0, NOW), null);
  assert.equal(view({}), null);
  assert.equal(transportView({ ...transport(), members: [] }, 0, NOW), null);
  assert.equal(view({ types: [{ type: 'boat', unit: 'rides' }] }), null, 'unknown types');
  assert.ok(view({ types: [stationsType] }));
  const inactive = view({ entries: [entry()] });
  assert.deepEqual(inactive.types, []);
  assert.equal(inactive.entries.length, 1, 'entries stay when the type is switched off');
  assert.equal(transportMembersView(null, 0, NOW), null);
  assert.equal(transportMembersView(transport(), 0, NOW), null);
});

test('every amount text: limits, no limit, singular, and minutes rounded by the limit', () => {
  const text = (unit, used, allowed, exceeded) =>
    amountText(t, amountView({ unit, used, allowed, exceeded }));
  assert.equal(text('stations', 7, 9), '7 of 9 stations');
  assert.equal(text('rides', 3, 2, true), '3 of 2 rides');
  assert.equal(text('rides', 0, 0), '0 of 0 rides');
  assert.equal(text('rides', 1, 1), '1 of 1 ride');
  assert.equal(text('stations', 2, 1, true), '2 of 1 station');
  assert.equal(text('rides', 3, null), '3 rides');
  assert.equal(text('rides', 1, null), '1 ride');
  assert.equal(text('rides', 0, null), '0 rides');
  assert.equal(text('stations', 1, null), '1 station');
  assert.equal(text('stations', 5, null), '5 stations');
  assert.equal(text('minutes', 41 * 60 + 59, null), '41 min');
  assert.equal(text('minutes', 12 * 60 + 59, 1800), '12 of 30 min');
  assert.equal(text('minutes', 1799, 1800), '29 of 30 min');
  assert.equal(text('minutes', 1800, 1800), '30 of 30 min');
  assert.equal(text('minutes', 1800, 1800, true), '31 of 30 min', 'never 30 of 30 when over');
  assert.equal(text('minutes', 1801, 1800, true), '31 of 30 min');
  assert.equal(text('minutes', 1860, 1800, true), '31 of 30 min');
  assert.equal(text('minutes', 1861, 1800, true), '32 of 30 min');
  assert.equal(text('minutes', 0, 0, true), '1 of 0 min');

  const german = (unit, used, allowed, exceeded) =>
    amountText(tDe, amountView({ unit, used, allowed, exceeded }));
  assert.equal(german('stations', 7, 9), '7 von 9 Stationen');
  assert.equal(german('rides', 3, 2, true), '3 von 2 Fahrten');
  assert.equal(german('rides', 1, null), '1 Fahrt');
  assert.equal(german('minutes', 720, 1800), '12 von 30 Min.');
});

test('the card lists active types in a fixed order; without a limit it shows rides, for buildings minutes', () => {
  const shown = view({
    types: [
      { type: 'building', unit: 'unlimited', onExceeded: 'operator' },
      { type: 'hitchhiking', unit: 'unlimited', onExceeded: 'operator' },
      { type: 'taxi', unit: 'rides', onExceeded: 'operator' },
      stationsType,
    ],
    totals: [
      total('publicTransport', 'stations', { allowed: 9, used: 4 }),
      total('taxi', 'rides', { allowed: 2, used: 3, over: true }),
      total('hitchhiking', 'unlimited', { rides: 3, used: null }),
      total('building', 'unlimited', { rides: 2, used: null, countedSeconds: 2470 }),
    ],
  });
  assert.deepEqual(
    shown.types.map((item) => [item.type, amountOf(item), item.total.exceeded]),
    [
      ['publicTransport', '4 of 9 stations', false],
      ['taxi', '3 of 2 rides', true],
      ['hitchhiking', '3 rides', false],
      ['building', '41 min', false],
    ],
  );
  assert.equal(shown.open, null);
});

test('a blank amount for the group is no limit, in the unit of the limit', () => {
  const shown = view({
    types: [stationsType],
    totals: [total('publicTransport', 'stations', { used: 5 })],
  });
  assert.equal(amountOf(shown.types[0]), '5 stations');
  assert.equal(shown.types[0].total.exceeded, false);
});

const buildingType = { type: 'building', unit: 'minutes', onExceeded: 'automatic' };
const inBuilding = (changes = {}, entryChanges = {}, totalChanges = {}) => ({
  types: [buildingType],
  totals: [
    total('building', 'minutes', { allowed: 1800, used: 1500, visitLimit: 1200, ...totalChanges }),
  ],
  entries: [
    entry({
      type: 'building',
      enteredAt: iso(-10),
      leftAt: null,
      stations: null,
      countedSeconds: 600,
      timeLimitAt: iso(5),
      ...entryChanges,
    }),
  ],
  ...changes,
});

test('an open entry ticks with the server clock: elapsed, used and what is left', () => {
  let shown = view(inBuilding());
  assert.equal(shown.open.countedSeconds, 600);
  assert.equal(shown.open.leftSeconds, 300);
  assert.equal(shown.open.limitAt, iso(5));
  assert.equal(amountText(t, shown.open.total.amount), '25 of 30 min');
  assert.equal(shown.open.over, false);

  shown = view(inBuilding(), 90);
  assert.equal(shown.open.countedSeconds, 690);
  assert.equal(shown.open.leftSeconds, 210);
  assert.equal(amountText(t, shown.open.total.amount), '26 of 30 min');
  assert.equal(shown.entries[0].countedSeconds, 690);

  // This phone's clock is 60 s behind the server's.
  shown = view(inBuilding(), 30, 60000);
  assert.equal(shown.open.countedSeconds, 690);
  // An answer from a moment ahead of the phone's clock never counts backwards.
  assert.equal(view(inBuilding(), -30).open.countedSeconds, 600);
});

test('the time passes the limit on the phone, before the next answer', () => {
  const before = view(inBuilding(), 299);
  assert.deepEqual([before.open.timeUp, before.open.over], [false, false]);
  const after = view(inBuilding(), 300);
  assert.deepEqual([after.open.timeUp, after.open.over, after.open.leftSeconds], [true, true, 0]);
  assert.equal(amountText(t, after.open.total.amount), '31 of 30 min');
  assert.equal(after.entries[0].over, true, 'also in the list of entries');
});

test('the limit per visit ends the time while the game total is not used up', () => {
  const shown = view(
    inBuilding({}, { countedSeconds: 1200, timeLimitAt: iso(0) }, { used: 1230, allowed: 3600 }),
  );
  assert.equal(shown.open.over, true);
  assert.equal(shown.open.timeUp, true);
  assert.equal(shown.types[0].total.exceeded, false);
  assert.equal(amountText(t, shown.open.total.amount), '20 of 60 min');
});

test('while the game is stopped nothing ticks and what is left comes from the amounts', () => {
  const shown = view(inBuilding({ running: false }), 3600);
  assert.equal(shown.open.countedSeconds, 600);
  assert.equal(shown.open.leftSeconds, 300, 'the earlier of visit (600) and game (300)');
  assert.equal(shown.open.limitAt, null);
  assert.equal(shown.open.paused, true);
  assert.equal(shown.open.over, false);
});

test('an open ride: over from the moment the server names, missing stations only with a station limit', () => {
  const ride = entry({ enteredAt: iso(-5), leftAt: null, stations: null, countedSeconds: 300 });
  const totals = [total('publicTransport', 'stations', { allowed: 9, used: 4 })];
  let shown = view({ types: [stationsType], totals, entries: [ride] });
  assert.equal(shown.open.stationsMissing, true);
  assert.equal(shown.open.over, false);
  assert.equal(shown.open.leftSeconds, null);
  assert.equal(shown.open.paused, false);
  shown = view({ types: [stationsType], totals, entries: [{ ...ride, overFrom: iso(-5) }] });
  assert.equal(shown.open.over, true);
  shown = view({
    types: [{ ...stationsType, unit: 'rides' }],
    totals: [total('publicTransport', 'rides', { allowed: 2, used: 1 })],
    entries: [ride],
  });
  assert.equal(shown.open.stationsMissing, false);
  // Switched off meanwhile: it can still be left.
  shown = view({ entries: [ride] });
  assert.equal(shown.open.active, false);
});

test('entries are listed newest first; invalid ones are left out', () => {
  const shown = view({
    types: [stationsType],
    totals: [],
    entries: [
      entry({ id: 1, enteredAt: iso(-50), leftAt: iso(-45), overFrom: iso(-50) }),
      entry({ id: 2, enteredAt: iso(-30), leftAt: iso(-25), createdBy: 'operator' }),
      entry({ id: 3, type: 'taxi', enteredAt: iso(-20), leftAt: iso(-15), stations: 3 }),
      entry({ id: 4, changedBy: 'Leitung', enteredAt: iso(-12), leftAt: iso(-11) }),
      entry({ id: 5, changedBy: 'Anna', enteredAt: iso(-9), leftAt: iso(-8) }),
      entry({ id: 6, type: 'boat' }),
      entry({ id: 0 }),
      entry({ id: 8, enteredAt: null }),
      null,
    ],
  });
  assert.deepEqual(
    shown.entries.map((item) => item.id),
    [5, 4, 3, 2, 1],
  );
  assert.deepEqual(
    shown.entries.map((item) => item.changedBy),
    [null, 'Leitung', null, null, null],
    'the own changes are not named',
  );
  assert.equal(shown.entries[3].addedByOperator, true);
  assert.equal(shown.entries[4].over, true);
  assert.equal(shown.entries[2].stations, null, 'only public transport has stations');
  assert.equal(
    entryLabel(t, shown.entries[2]),
    `Taxi ${formatClock(iso(-20))}–${formatClock(iso(-15))}`,
  );
});

test('spectators get everyone', () => {
  const value = transport({ memberId: 90, role: 'spectator', types: [stationsType] });
  value.members = [
    {
      memberId: 40,
      name: 'Anna',
      role: 'player',
      number: 1,
      totals: [total('publicTransport', 'stations', { allowed: 6, used: 7, over: true })],
      entries: [entry({ leftAt: null, overFrom: iso(-1) })],
    },
    { memberId: 41, name: 'Ben', role: 'supporter', number: 2, totals: [], entries: [] },
    { memberId: null },
  ];
  const members = transportMembersView(value, 0, NOW);
  assert.deepEqual(
    members.map((item) => [item.name, item.role, item.number, item.open?.over ?? null]),
    [
      ['Anna', 'player', 1, true],
      ['Ben', 'supporter', 2, null],
    ],
  );
  assert.equal(amountOf(members[1].types[0]), '0 stations');
  assert.equal(transportView(value, 0, NOW), null, 'a spectator has no rides of their own');
});

test('entering is blocked while the game is stopped and for a caught person', () => {
  assert.equal(enterBlockedReason({ running: true, caught: false }), null);
  assert.equal(enterBlockedReason({ running: false, caught: false }), 'stopped');
  assert.equal(enterBlockedReason({ running: false, caught: true }), 'caught');
});

test('a stations field takes up to three digits; an empty one means missing', () => {
  assert.equal(stationsInput('1a2-3.4'), '123');
  assert.equal(parseStations('07'), 7);
  assert.equal(parseStations('0'), 0);
  assert.equal(parseStations(''), null);
  assert.equal(parseStations('x'), null);
});

const clockInput = (milliseconds) => {
  const date = new Date(milliseconds);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
};

test('the start: now, minutes ago or a time of day, on the server clock', () => {
  const shown = view({ types: [stationsType] }, 0, 120000);
  const serverTime = NOW + 120000;
  assert.deepEqual(enterTime(shown, { when: 'now' }), { at: serverTime, problem: null });
  assert.equal(enterTime(shown, { when: 5 }).at, serverTime - 300000);
  assert.equal(enterTime(shown, { when: 10 }).at, serverTime - 600000);
  assert.equal(
    enterTime(shown, { when: 'other', time: clockInput(NOW - 1800000) }).at,
    NOW - 1800000,
  );
  assert.equal(enterTime(shown, { when: 'other', time: '' }).problem.code, 'noTime');
  assert.equal(
    enterTime(shown, { when: 'other', time: clockInput(serverTime + 600000) }).problem.code,
    'future',
  );
});

test('a time of day before midnight is yesterday, one just ahead is a slip', () => {
  const midnight = new Date(2026, 11, 25, 0, 10).getTime();
  const shown = transportView(
    transport({ types: [stationsType], serverTime: new Date(midnight).toISOString() }),
    0,
    midnight,
  );
  assert.equal(
    enterTime(shown, { when: 'other', time: '23:50' }).at,
    new Date(2026, 11, 24, 23, 50).getTime(),
  );
  assert.equal(enterTime(shown, { when: 'other', time: '00:20' }).problem.code, 'future');
});

test('a start inside another entry names that entry; the minute it ended in is fine', () => {
  const shown = view({
    types: [stationsType],
    entries: [entry({ id: 1, enteredAt: iso(-30), leftAt: iso(-7, 20) })],
  });
  const tooEarly = enterTime(shown, { when: 10 });
  assert.equal(tooEarly.problem.code, 'overlap');
  assert.equal(tooEarly.problem.entry.id, 1);
  assert.match(refusalText(t, tooEarly.problem), /another entry \(Public transport .+–.+\)\.$/);
  assert.equal(enterTime(shown, { when: 5 }).problem, null);
  const sameMinute = enterTime(shown, { when: 'other', time: clockInput(NOW - 7 * 60000) });
  assert.deepEqual(sameMinute, { at: Date.parse(iso(-7, 20)), problem: null });

  const riding = view({
    types: [stationsType],
    entries: [entry({ id: 2, enteredAt: iso(-3), leftAt: null })],
  });
  assert.equal(enterTime(riding, { when: 5 }).problem.entry.id, 2);
  assert.equal(enterTime(riding, { when: 'now' }).problem, null);
});

const preview = (value, options) => {
  const shown = view(value);
  return enterPreview(shown, { at: shown.current, ...options });
};

test('the preview of a ride: within the limit, above it with who decides, without a limit', () => {
  const stations = (allowed, onExceeded = 'automatic') => ({
    types: [{ ...stationsType, onExceeded }],
    totals: [total('publicTransport', 'stations', { allowed, used: 4 })],
  });
  const ride = { type: 'publicTransport', stations: 3 };
  assert.equal(previewText(t, preview(stations(9), ride)), 'This makes 7 of 9 stations.');
  assert.equal(
    previewText(t, preview(stations(9), { ...ride, stations: 5 })),
    'This makes 9 of 9 stations.',
  );
  assert.equal(
    previewText(t, preview(stations(9), { ...ride, stations: 6 })),
    'This makes 10 of 9 stations. A live ping to Tschugger starts at once.',
  );
  assert.equal(
    previewText(t, preview(stations(9, 'operator'), { ...ride, stations: 6 })),
    'This makes 10 of 9 stations. The operator decides about a penalty.',
  );
  assert.equal(
    previewText(tDe, preview(stations(9), { ...ride, stations: 6 })),
    'Damit bist du bei 10 von 9 Stationen. Ein Live-Ping an die Tschugger startet sofort.',
  );
  assert.equal(
    previewText(t, preview(stations(9), { ...ride, stations: null })),
    'This makes 4 of 9 stations.',
  );
  // Above the limit already: another ride exceeds it even without a number.
  assert.equal(preview(stations(3), { ...ride, stations: null }).consequence, 'live');
  assert.equal(previewText(t, preview(stations(null), ride)), 'This makes 7 stations.');

  const rides = {
    types: [{ type: 'taxi', unit: 'rides', onExceeded: 'operator' }],
    totals: [total('taxi', 'rides', { allowed: 2, used: 1 })],
  };
  assert.equal(previewText(t, preview(rides, { type: 'taxi' })), 'This makes 2 of 2 rides.');
  rides.totals[0].used = 2;
  assert.equal(preview(rides, { type: 'taxi' }).consequence, 'operator');
  // A limit of 0 makes every ride a violation.
  rides.totals[0] = total('taxi', 'rides', { allowed: 0, used: 0 });
  assert.equal(
    previewText(t, preview(rides, { type: 'taxi' })),
    'This makes 1 of 0 rides. The operator decides about a penalty.',
  );
  assert.equal(preview(rides, { type: 'building' }), null, 'an inactive type has no preview');
  assert.equal(previewText(t, null), '');
});

test('the preview of a building: time left, or used up for the game or the visit', () => {
  const building = (used, changes = {}) => ({
    types: [buildingType],
    totals: [total('building', 'minutes', { allowed: 1800, used, visitLimit: 1200, ...changes })],
  });
  const text = (value, minutesAgo = 0) => {
    const shown = view(value);
    return previewText(
      t,
      enterPreview(shown, { type: 'building', at: shown.current - minutesAgo * 60000 }),
    );
  };
  assert.equal(text(building(0)), 'You have 20 min left.', 'the visit ends first');
  assert.equal(text(building(1000)), 'You have 13 min left.', 'the game ends first');
  assert.equal(text(building(1000), 5), 'You have 8 min left.', 'time already spent inside');
  assert.equal(text(building(1755)), 'You have 45 s left.');
  assert.equal(
    text(building(1800)),
    'Your time is already used up. A live ping to Tschugger starts at once.',
  );
  assert.equal(
    text(building(0), 20),
    'Your time for this visit is already up. A live ping to Tschugger starts at once.',
  );
  assert.equal(text(building(0, { allowed: null, visitLimit: null })), '');
  const unlimited = { types: [{ ...buildingType, unit: 'unlimited' }], totals: [] };
  assert.equal(text(unlimited), '', 'without a limit there is nothing to say');
});

test('changing lines: the ride so far keeps or changes its stations, and its time only moves on', () => {
  const riding = (type, changes) => ({
    types: [type],
    totals: [total('publicTransport', type.unit, changes)],
    entries: [entry({ leftAt: null, enteredAt: iso(-10), countedSeconds: 600, stations: 4 })],
  });
  const change = (value, options) => {
    const shown = view(value);
    return enterPreview(shown, { type: 'publicTransport', at: shown.current, ...options });
  };
  const stations = riding(stationsType, { allowed: 9, used: 6 });
  assert.equal(
    previewText(t, change(stations, { stations: 2, leaveStations: 4 })),
    'This makes 8 of 9 stations.',
  );
  assert.equal(
    previewText(t, change(stations, { stations: 2, leaveStations: 6 })),
    'This makes 10 of 9 stations. A live ping to Tschugger starts at once.',
  );
  // An emptied field sends nothing, so the 4 stored stations still count.
  const emptied = change(stations, { stations: 4, leaveStations: null });
  assert.equal(
    previewText(t, emptied),
    'This makes 10 of 9 stations. A live ping to Tschugger starts at once.',
  );
  // A live ping that ends with the ride goes on with the new one; one with an end is another matter.
  const above = riding(stationsType, { allowed: 9, used: 12 });
  const ping = { source: 'penalty', penaltyType: 'publicTransport' };
  assert.equal(
    previewText(t, change(above, { stations: 2, leaveStations: 4, live: [ping] })),
    'This makes 14 of 9 stations. The live ping to Tschugger goes on.',
  );
  for (const live of [
    [],
    [{ ...ping, endsAt: iso(5) }],
    [{ ...ping, penaltyType: 'taxi' }],
    [{ source: 'manual' }],
  ]) {
    assert.equal(change(above, { stations: 2, leaveStations: 4, live }).consequence, 'live');
  }
  const minutes = riding({ ...stationsType, unit: 'minutes' }, { allowed: 1800, used: 900 });
  const shown = view(minutes);
  assert.equal(
    enterPreview(shown, { type: 'publicTransport', at: shown.current - 300000 }).leftSeconds,
    900,
    'five minutes ago belong to one ride or the other',
  );
});

test('changing stations: the setting decides while riding, the operator afterwards', () => {
  const value = (open, onExceeded = 'automatic') =>
    view({
      types: [{ ...stationsType, onExceeded }],
      totals: [total('publicTransport', 'stations', { allowed: 9, used: 6 })],
      entries: [entry({ stations: 4, leftAt: open ? null : iso(-10) })],
    });
  const change = (shown, stations, options) =>
    stationsPreview(shown, shown.entries[0], stations, options);
  assert.equal(previewText(t, change(value(true), 7)), 'This makes 9 of 9 stations.');
  assert.equal(change(value(true), 8).consequence, 'live');
  assert.equal(change(value(true, 'operator'), 8).consequence, 'operator');
  assert.equal(change(value(true), 8, { leaving: true }).consequence, 'operator');
  assert.equal(change(value(false), 8).consequence, 'operator');
  assert.equal(previewText(t, change(value(false), null)), 'This makes 2 of 9 stations.');
  assert.equal(previewText(t, change(value(true), null)), 'This makes 2 of 9 stations.');
  assert.equal(
    previewText(t, change(value(true), null, { leaving: true })),
    'This makes 6 of 9 stations.',
    'leaving with an emptied field keeps the stored number',
  );

  // Above the limit already: fewer stations ask nobody, and an open entry gets no second penalty.
  const over = (open) =>
    view({
      types: [stationsType],
      totals: [total('publicTransport', 'stations', { allowed: 9, used: 12 })],
      entries: [entry({ stations: 8, leftAt: open ? null : iso(-10), overFrom: iso(-20) })],
    });
  assert.deepEqual(
    [change(over(false), 7).exceeded, change(over(false), 7).consequence],
    ['limit', null],
  );
  assert.equal(change(over(false), 9).consequence, 'operator');
  assert.equal(change(over(true), 9).consequence, null);

  const rides = view({
    types: [{ ...stationsType, unit: 'rides' }],
    totals: [total('publicTransport', 'rides', { allowed: 1, used: 1 })],
    entries: [entry()],
  });
  assert.equal(change(rides, 9), null, 'stations are not limited');
});

test('requests: only what the member said is sent', () => {
  const clientKey = newClientKey();
  assert.match(clientKey, /^[0-9a-f]{32}$/);
  assert.notEqual(clientKey, newClientKey());
  assert.deepEqual(
    enterRequest({ type: 'publicTransport', stations: 6, when: 'now', at: NOW, clientKey }),
    {
      method: 'POST',
      url: '/api/game-transport/entries',
      body: { type: 'publicTransport', stations: 6, clientKey },
    },
  );
  const open = { id: 7, type: 'publicTransport', stations: 4 };
  assert.deepEqual(
    enterRequest({
      type: 'building',
      stations: 3,
      when: 5,
      at: NOW - 300000,
      clientKey,
      leave: open,
      leaveStations: 6,
    }).body,
    {
      type: 'building',
      enteredAt: iso(-5),
      clientKey,
      leave: { entryId: 7, stations: 6 },
    },
  );
  assert.deepEqual(
    enterRequest({ type: 'taxi', when: 'now', at: NOW, clientKey, leave: open, leaveStations: 4 })
      .body.leave,
    { entryId: 7 },
  );
  assert.deepEqual(leaveRequest(open, 4), {
    method: 'POST',
    url: '/api/game-transport/entries/7/leave',
    body: {},
  });
  assert.deepEqual(leaveRequest(open, 5).body, { stations: 5 });
  assert.deepEqual(leaveRequest(open, 5, { leftAt: iso(-1) }).body, {
    stations: 5,
    leftAt: iso(-1),
  });
  assert.deepEqual(leaveRequest({ id: 8, type: 'building', stations: null }, 5).body, {});
  assert.deepEqual(leaveRequest(open, null, { tappedAt: iso(0) }).body, { tappedAt: iso(0) });
  assert.deepEqual(stationsRequest(open, null, 4), {
    method: 'PUT',
    url: '/api/game-transport/entries/7/stations',
    body: { stations: null, expectedStations: 4 },
  });
});

const refused = (code, changes = {}) =>
  JSON.stringify({ message: 'Refused', errors: [{ code, message: 'English', ...changes }] });

test('refusals are read from the answer and worded in both languages', () => {
  for (const code of [
    'notRunning',
    'future',
    'order',
    'overlap',
    'openEntry',
    'inactive',
    'caught',
    'changed',
    'gameStopped',
    'noAccess',
    'gone',
  ]) {
    for (const translate of [t, tDe]) {
      const text = refusalText(translate, refusalOf(refused(code)));
      assert.notEqual(text, 'English', code);
      assert.doesNotMatch(text, /[{}]|gameTransport|gameNow/, code);
    }
  }
  assert.equal(
    refusalText(tDe, refusalOf(refused('openEntry', { entry: entry({ leftAt: null }) }))),
    `Du hast noch einen offenen Eintrag (ÖV seit ${formatClock(iso(-20))}). Beende ihn zuerst.`,
  );
  assert.equal(
    refusalText(t, refusalOf(refused('overlap', { entry: { id: 7 } }))),
    'This time overlaps with another entry.',
    'an incomplete entry is not named',
  );
  assert.equal(refusalText(t, refusalOf(refused('limitInUse'))), 'English');
  assert.equal(refusalText(t, refusalOf(refused('unknown', { message: '' }))), 'Refused');
  for (const text of ['<html>', '{"errors":[]}', 'null', undefined]) {
    assert.equal(refusalOf(text), null);
  }
  assert.equal(refusalText(t, { code: null }), 'That did not work. Please try again.');
});

const queued = (changes = {}) => ({
  id: 'k1',
  kind: 'enter',
  state: 'waiting',
  at: iso(-5),
  type: 'publicTransport',
  enteredAt: iso(-5),
  leftAt: null,
  stations: 3,
  leave: null,
  entryId: null,
  answeredAt: null,
  tried: [],
  directUntil: null,
  ...changes,
});
const withQueue = (value, items, seconds = 0) =>
  transportView(transport(value), 0, NOW + seconds * 1000, { items });

test('a saved Enter counts like an entry: rides, stations and the limit', () => {
  const stations = {
    types: [stationsType],
    totals: [total('publicTransport', 'stations', { allowed: 6, used: 4, rides: 1, stations: 4 })],
    entries: [entry()],
  };
  let shown = withQueue(stations, [queued()], 10);
  assert.equal(shown.waiting, true);
  assert.equal(amountOf(shown.types[0]), '7 of 6 stations');
  assert.deepEqual(
    [shown.open.id, shown.open.ref, shown.open.notSent, shown.open.over],
    ['k1', 'k1', true, true],
  );
  assert.equal(shown.open.countedSeconds, 310);
  assert.equal(shown.entries[1].over, false, 'the ride before is within the limit');
  assert.equal(shown.entries[1].notSent, false);
  shown = withQueue(stations, [queued({ stations: null })]);
  assert.equal(shown.open.stationsMissing, true);
  assert.equal(shown.open.over, false);

  // Refused, sent long ago, or still on its way: no entry.
  for (const changes of [
    { state: 'refused' },
    { state: 'sent', entryId: 8, answeredAt: iso(-4) },
    { directUntil: NOW + 5000 },
    { entryId: 8, answeredAt: iso(-1), tried: [3] },
  ]) {
    assert.equal(withQueue(stations, [queued(changes)]).entries.length, 1);
  }
  // Sent by another page, and not read here yet.
  shown = withQueue(stations, [queued({ state: 'sent', entryId: 8, answeredAt: iso(1) })]);
  assert.deepEqual([shown.open.id, shown.open.ref, shown.open.notSent], [8, 'k1', false]);
  assert.equal(shown.waiting, false);

  const rides = {
    types: [{ type: 'taxi', unit: 'rides', onExceeded: 'automatic' }],
    totals: [total('taxi', 'rides', { allowed: 1, used: 1, rides: 1 })],
    entries: [entry({ type: 'taxi', stations: null })],
  };
  shown = withQueue(rides, [queued({ type: 'taxi', stations: undefined })]);
  assert.equal(amountOf(shown.types[0]), '2 of 1 ride');
  assert.equal(shown.open.over, true);
  assert.equal(shown.entries[1].over, false);
});

test("a saved visit's time runs, and passes the limit while nothing is sent", () => {
  const building = (used) => ({
    types: [buildingType],
    totals: [
      total('building', 'minutes', { allowed: 1800, used, countedSeconds: used, visitLimit: 1200 }),
    ],
  });
  const visit = queued({ type: 'building', stations: undefined });
  let shown = withQueue(building(1000), [visit], 60);
  assert.equal(shown.open.countedSeconds, 360);
  assert.equal(shown.open.leftSeconds, 440);
  assert.equal(shown.open.limitAt, iso(1, 440));
  assert.equal(amountText(t, shown.open.total.amount), '22 of 30 min');
  shown = withQueue(building(1000), [visit], 500);
  assert.deepEqual([shown.open.timeUp, shown.open.over, shown.open.leftSeconds], [true, true, 0]);
  shown = withQueue(building(0), [visit], 900);
  assert.equal(shown.open.timeUp, true, 'the visit is up before the game');
  shown = withQueue(building(1000), [{ ...visit, leftAt: iso(-1) }], 500);
  assert.equal(shown.open, null);
  assert.equal(shown.entries[0].countedSeconds, 240);
  assert.equal(shown.entries[0].over, false);
  assert.equal(shown.types[0].total.used, 1240);
});

test('a saved Leave stops the clock of the entry at its time', () => {
  const leave = queued({ kind: 'change', entryId: 7, leftAt: iso(2), stations: undefined });
  const shown = withQueue(inBuilding(), [leave], 600);
  assert.equal(shown.open, null);
  assert.deepEqual(
    [shown.entries[0].countedSeconds, shown.entries[0].notSent, shown.entries[0].leftAt],
    [720, true, iso(2)],
  );
  assert.equal(shown.types[0].total.used, 1620);
  assert.equal(shown.types[0].total.exceeded, false);
  // Read again after the person left, while the server still counts.
  const later = withQueue(
    inBuilding({}, { countedSeconds: 600 }),
    [{ ...leave, leftAt: iso(-3) }],
    10,
  );
  assert.equal(later.entries[0].countedSeconds, 420);
  assert.equal(later.types[0].total.used, 1320);
});

test('while taps wait, a preview promises a live ping only once this is sent', () => {
  const value = {
    types: [stationsType, { type: 'taxi', unit: 'rides', onExceeded: 'operator' }],
    totals: [
      total('publicTransport', 'stations', { allowed: 6, used: 4, stations: 4, rides: 1 }),
      total('taxi', 'rides', { allowed: 0, used: 0 }),
    ],
    entries: [entry()],
  };
  const shown = withQueue(value, [queued({ stations: 1 })]);
  const options = { type: 'publicTransport', stations: 4, leaveStations: 1, at: shown.current };
  assert.equal(
    previewText(t, enterPreview(shown, options)),
    'This makes 9 of 6 stations. A live ping to Tschugger starts once this is sent.',
  );
  assert.equal(stationsPreview(shown, shown.open, 9).consequence, 'whenSent');
  assert.equal(enterPreview(shown, { ...options, type: 'taxi' }).consequence, 'operator');
});

test('a refused tap entered again: its end, its exact times, and what it would make', () => {
  const shown = view({
    types: [stationsType, { ...buildingType }],
    totals: [
      total('publicTransport', 'stations', { allowed: 6, used: 4 }),
      total('building', 'minutes', { allowed: 1800, used: 1500, visitLimit: 1200 }),
    ],
    entries: [entry({ id: 1, enteredAt: iso(-30), leftAt: iso(-20) })],
  });
  const original = { time: clockInput(NOW - 15 * 60000), at: NOW - 15 * 60000 + 20000 };
  assert.equal(
    enterTime(shown, { when: 'other', time: original.time, original }).at,
    original.at,
    'an unchanged time keeps its seconds',
  );
  const ended = (minutes, enteredAt = original.at) =>
    leaveTime(shown, { enteredAt, time: clockInput(NOW + minutes * 60000) }).problem;
  assert.equal(ended(-5), null);
  assert.equal(ended(-15).code, 'order');
  assert.equal(ended(5).code, 'future');
  assert.equal(ended(-5, NOW - 40 * 60000).code, 'overlap');
  assert.equal(leaveTime(shown, { enteredAt: original.at, time: '' }).problem.code, 'noTime');

  const finished = (type, from, to, stations) =>
    previewText(
      t,
      enterPreview(shown, { type, stations, at: NOW + from * 60000, leftAt: NOW + to * 60000 }),
    );
  assert.equal(
    finished('publicTransport', -15, -5, 3),
    'This makes 7 of 6 stations. The operator decides about a penalty.',
  );
  assert.equal(finished('building', -15, -11), 'This makes 29 of 30 min.');
  assert.equal(
    finished('building', -15, -5),
    'This makes 35 of 30 min. The operator decides about a penalty.',
  );
});

test("a penalty's reason for hunters names the type in the reader's language, without numbers", () => {
  const share = (penaltyType) => ({ source: 'penalty', penaltyType, reason: 'Penalty: taxi' });
  assert.deepEqual(
    TRANSPORT_TYPES.map((type) => liveShareReason(t, share(type))),
    ['Penalty: public transport', 'Penalty: taxi', 'Penalty: hitchhiking', 'Penalty: building'],
  );
  assert.equal(liveShareReason(tDe, share('publicTransport')), 'Strafe: ÖV');
  assert.equal(liveShareReason(tDe, share('boat')), 'Strafe');
});

test('English and German have the same texts with the same placeholders', () => {
  const pattern = /^game(Transport|NowPenalty|NowBreakPenalty|LiveSharePenalty)/;
  const keys = (texts) => Object.keys(texts).filter((key) => pattern.test(key));
  assert.ok(keys(en).length > 60);
  assert.deepEqual(keys(de), keys(en));
  const placeholders = (text) =>
    [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1].toLowerCase()).sort();
  for (const key of keys(en)) {
    assert.deepEqual(placeholders(de[key]), placeholders(en[key]), key);
  }
  const files = ['transportView.js', 'gameNow.js', 'gameText.js', 'TransportCard.jsx']
    .concat(['TransportEntries.jsx', 'TransportEnterDialog.jsx'])
    .concat(['transportQueue.js', 'TransportQueueNotes.jsx'])
    .map((name) => readFileSync(new URL(name, import.meta.url), 'utf8'))
    .join('\n');
  const used = new Set(
    [...files.matchAll(/'(game[A-Z]\w+)'/g)]
      .map((match) => match[1])
      .filter((key) => pattern.test(key)),
  );
  for (const key of used) assert.ok(en[key], `${key} is used but missing`);
  for (const key of keys(en)) assert.ok(used.has(key), `${key} is not used`);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gameTranslator } from './gameText.js';
import { formatClock } from './gameView.js';
import { nowRows, nowText } from './gameNow.js';
import {
  addTap,
  createTransportQueue,
  emptyQueue,
  parseQueue,
  queueKey,
  queueNotes,
  readAnswer,
  tapText,
} from './transportQueue.js';
import { enterTime, leaveTime, refusalText, transportView } from './transportView.js';

const en = JSON.parse(readFileSync(new URL('../resources/l10n/en.json', import.meta.url), 'utf8'));
const t = gameTranslator((key) => en[key] ?? key, { hunter: 'Tschugger' });

const START = Date.parse('2026-12-24T14:00:00Z');
const MINUTE = 60000;
const iso = (time) => new Date(time).toISOString();
const GENERATION = '11111111-1111-1111-1111-111111111111';
const NEXT_GENERATION = '22222222-2222-2222-2222-222222222222';
const ANNA = { userId: 5, gameSessionId: 3, memberId: 40 };

const settle = async () => {
  for (let index = 0; index < 200; index += 1) await Promise.resolve();
};

/** localStorage of one phone, shared by its pages. */
const createStorage = () => {
  const values = new Map();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    key: (index) => [...values.keys()][index] ?? null,
    get length() {
      return values.size;
    },
  };
};

const createLocks = () => {
  const held = new Set();
  return {
    request: async (name, options, work) => {
      assert.equal(options.ifAvailable, true);
      if (held.has(name)) return work(null);
      held.add(name);
      try {
        return await work({ name });
      } finally {
        held.delete(name);
      }
    },
  };
};

/** The rules of the server's GameTransportService that the queue relies on, and a connection that can fail. */
const createWorld = () => {
  const world = {
    now: START,
    member: 40,
    session: 3,
    entries: [],
    keys: new Map(),
    nextId: 100,
    runningSince: START - 60 * MINUTE,
    caught: false,
    generation: GENERATION,
    resetAt: iso(START - 90 * MINUTE),
    // Every write that arrived, as `METHOD path`, with its body.
    log: [],
    requests: 0,
    // Called for each request: 'ok', 'offline', 'lost' (arrives, the answer does not), or a status.
    connection: () => 'ok',
  };
  const refuse = (code, entry) => ({
    status: 422,
    body: JSON.stringify({ message: code, errors: [{ code, message: code, entry }] }),
  });
  const document = (entryId) => ({
    status: 200,
    body: JSON.stringify({
      gameSessionId: world.session,
      memberId: world.member,
      role: 'player',
      serverTime: iso(world.now),
      running: true,
      types: [
        { type: 'publicTransport', unit: 'stations', onExceeded: 'automatic' },
        { type: 'taxi', unit: 'rides', onExceeded: 'automatic' },
        { type: 'building', unit: 'minutes', onExceeded: 'automatic' },
      ],
      members: [
        {
          memberId: world.member,
          name: 'Anna',
          role: 'player',
          number: 1,
          totals: [
            {
              type: 'publicTransport',
              unit: 'stations',
              allowed: 9,
              used: world.entries.reduce((sum, item) => sum + (item.stations ?? 0), 0),
              rides: world.entries.filter((item) => item.type === 'publicTransport').length,
            },
            {
              type: 'taxi',
              unit: 'rides',
              allowed: 1,
              used: world.entries.filter((item) => item.type === 'taxi').length,
            },
            { type: 'building', unit: 'minutes', allowed: 1800, used: 0, visitLimit: 1200 },
          ],
          entries: world.entries.map((item) => ({ ...item, countedSeconds: 0 })),
        },
      ],
      ...(entryId ? { entryId } : {}),
    }),
  });
  const check = (entry, others) => {
    const entered = Date.parse(entry.enteredAt);
    const left = entry.leftAt === null ? Infinity : Date.parse(entry.leftAt);
    if (entered < world.runningSince) return refuse('notRunning');
    if (left <= entered) return refuse('order');
    for (const other of others) {
      if (!entry.leftAt && !other.leftAt) return refuse('openEntry', other);
      const end = other.leftAt === null ? Infinity : Date.parse(other.leftAt);
      if (entered < end && Date.parse(other.enteredAt) < left) return refuse('overlap', other);
    }
    return null;
  };
  const write = (method, url, body) => {
    const path = url.replace('/api/game-transport/', '');
    world.log.push([`${method} ${path}`, body]);
    // A tap for now counts from its arrival, unless it was on its way for more than 15 s.
    const late = Date.parse(body.tappedAt) < world.now - 15000;
    const tapped = late ? body.tappedAt : iso(world.now);
    if (path === 'entries') {
      if (body.memberId !== world.member) return refuse('otherMember');
      if (world.keys.has(body.clientKey)) return document(world.keys.get(body.clientKey));
      if (world.caught) return refuse('caught');
      const entry = {
        id: world.nextId,
        type: body.type,
        enteredAt: body.enteredAt ?? tapped,
        leftAt: body.leftAt ?? null,
        stations: body.stations ?? null,
        createdBy: 'member',
      };
      let others = world.entries;
      const previous = others.find((item) => item.id === body.leave?.entryId);
      if (body.leave && !previous) return { status: 404, body: 'Entry not found' };
      if (body.leave?.stations !== undefined && previous.type !== 'publicTransport') {
        return { status: 400, body: 'Only public transport has stations' };
      }
      const open = previous?.leftAt === null ? previous : null;
      if (open) {
        if (Date.parse(entry.enteredAt) <= Date.parse(open.enteredAt)) return refuse('order', open);
        const ended = {
          ...open,
          leftAt: entry.enteredAt,
          stations: body.leave.stations ?? open.stations,
        };
        others = others.map((item) => (item === open ? ended : item));
      }
      const problem = check(entry, others);
      if (problem) return problem;
      world.entries = [...others, entry];
      world.nextId += 1;
      world.keys.set(body.clientKey, entry.id);
      return document(entry.id);
    }
    const [, id, action] = path.split('/');
    const entry = world.entries.find((item) => item.id === Number(id));
    if (!entry) return { status: 404, body: 'jakarta.ws.rs.NotFoundException' };
    if (action === 'leave') {
      if (entry.leftAt !== null) return document(entry.id);
      if (world.caught) return refuse('caught');
      const ended = {
        ...entry,
        leftAt: body.leftAt ?? tapped,
        stations: body.stations ?? entry.stations,
      };
      const problem = check(
        ended,
        world.entries.filter((item) => item !== entry),
      );
      if (problem) return problem;
      Object.assign(entry, ended);
    } else {
      if (entry.stations === body.stations) return document(entry.id);
      if (world.caught) return refuse('caught');
      if (entry.stations !== body.expectedStations) return refuse('changed', entry);
      entry.stations = body.stations;
    }
    return document(entry.id);
  };
  world.document = () => JSON.parse(document().body);
  world.request = async ({ method = 'GET', url, body }) => {
    world.requests += 1;
    // The server reads JSON, never the page's own objects.
    const sent = body && JSON.parse(JSON.stringify(body));
    const connection = await world.connection({ method, url, body: sent });
    if (connection === 'offline') throw new TypeError('Failed to fetch');
    if (typeof connection === 'number') return { status: connection, body: '<html></html>' };
    let answer;
    if (method !== 'GET') answer = write(method, url, sent);
    else if (url.startsWith('/api/game-notifications')) {
      assert.match(url, /\?gameSessionId=3&limit=1$/);
      answer = {
        status: 200,
        body: JSON.stringify({ generation: world.generation, resetAt: world.resetAt, items: [] }),
      };
    } else answer = document();
    if (connection === 'lost') throw new TypeError('Failed to fetch');
    return answer;
  };
  return world;
};

/** One open page: its queue, and what its card would show. */
const openPage = (
  world,
  { storage = createStorage(), locks = createLocks(), member = ANNA, ...options } = {},
) => {
  const page = { storage, locks, queue: null, transport: world.document() };
  let key = 0;
  const id = options.name ?? 'page';
  page.instance = createTransportQueue({
    getStorage: () => storage,
    getLocks: () => locks,
    request: world.request,
    now: () => world.now,
    delay: () => Promise.resolve(),
    newKey: () => {
      key += 1;
      return `${id}-${key}`;
    },
    ...options,
  });
  page.open = (value = member) =>
    page.instance.open(value, {
      onChange: (queue) => {
        page.queue = queue;
      },
      onTransport: (transport) => {
        page.transport = transport;
      },
      generation: () => options.generation ?? world.generation,
    });
  page.view = () => transportView(page.transport, 0, world.now, page.queue);
  page.notes = () => queueNotes(page.queue, page.transport, world.now);
  page.tap = (action) => page.instance.tap({ at: world.now, ...action });
  page.enter = (type, action = {}) =>
    page.tap({
      kind: 'enter',
      type,
      stations: null,
      now: true,
      enteredAt: world.now,
      leave: page.view().open,
      ...action,
    });
  page.leave = (action = {}) =>
    page.tap({ kind: 'leave', entry: page.view().open, stations: null, now: true, ...action });
  page.setStations = (stations, entry = page.view().open) =>
    page.tap({ kind: 'stations', entry, stations });
  page.flush = () => page.instance.flush();
  page.open();
  return page;
};

const offline = () => 'offline';
const online = () => 'ok';
const times = (world) =>
  world.entries.map((entry) => [
    entry.type,
    (Date.parse(entry.enteredAt) - START) / MINUTE,
    entry.leftAt && (Date.parse(entry.leftAt) - START) / MINUTE,
    entry.stations,
  ]);
const writes = (world) => world.log.map(([name]) => name);

test("with a connection a tap goes out at once, for the server's own time, and leaves nothing behind", async () => {
  const world = createWorld();
  const page = openPage(world);
  assert.deepEqual(await page.enter('publicTransport', { stations: 3 }), { ok: true });
  assert.deepEqual(world.log, [
    [
      'POST entries',
      {
        type: 'publicTransport',
        stations: 3,
        clientKey: 'page-2',
        tappedAt: iso(START),
        memberId: 40,
      },
    ],
  ]);
  assert.equal(page.view().open.id, 100);
  world.now += 5 * MINUTE;
  assert.deepEqual(await page.leave({ stations: 4 }), { ok: true });
  assert.deepEqual(world.log[1], [
    'POST entries/100/leave',
    { stations: 4, tappedAt: iso(START + 5 * MINUTE) },
  ]);
  assert.equal(page.storage.values.size, 0);
  assert.equal(page.notes(), null);
  assert.equal(world.requests, 2, 'nothing waits, so nothing else is asked');
});

test('a refusal with a connection is an answer, not a saved tap', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.caught = true;
  const result = await page.enter('taxi');
  assert.equal(result.ok, false);
  assert.equal(result.refusal.code, 'caught');
  assert.equal(page.notes(), null);
  assert.equal(page.storage.values.size, 0);
});

test('without a connection a tap is saved with its time and shows as if it had worked', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = offline;
  assert.deepEqual(await page.enter('publicTransport', { stations: 10 }), {
    ok: true,
    saved: true,
  });
  world.now += 6 * MINUTE;
  const { open, types } = page.view();
  assert.equal(open.notSent, true);
  assert.equal(open.countedSeconds, 360);
  assert.equal(open.enteredAt, iso(START));
  assert.equal(open.over, true, '10 of 9 stations');
  assert.equal(types[0].total.used, 10);
  assert.equal(page.notes().waiting, 1);

  await page.flush();
  assert.equal(page.notes().waiting, 1, 'still no connection');
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [['publicTransport', 0, null, 10]]);
  assert.equal(page.notes(), null);
  assert.equal(page.view().open.notSent, false);
  assert.equal(page.view().open.id, 100);
});

test('an entry keeps its name while it gets its ID, so typed text and dialogs stay', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = offline;
  await page.enter('publicTransport');
  const { ref } = page.view().open;
  world.connection = online;
  await page.flush();
  assert.equal(page.view().open.id, 100);
  assert.equal(page.view().open.ref, ref);
});

test('the time is that of the tap, not of a slow first attempt or of sending', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = () => {
    world.now += 8000;
    return 'offline';
  };
  await page.enter('building');
  world.now += 10 * MINUTE;
  await page.leave();
  world.connection = online;
  world.now += 30 * MINUTE;
  await page.flush();
  assert.equal(world.entries[0].enteredAt, iso(START));
  assert.equal(world.entries[0].leftAt, iso(START + 8000 + 10 * MINUTE));
});

test('Enter and Leave that both wait are one finished entry', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = offline;
  await page.enter('publicTransport');
  world.now += 4 * MINUTE;
  await page.setStations(2);
  world.now += 4 * MINUTE;
  await page.leave({ stations: 3 });
  assert.equal(page.view().open, null);
  const [entry] = page.view().entries;
  assert.deepEqual([entry.notSent, entry.countedSeconds, entry.stations], [true, 480, 3]);
  world.connection = online;
  await page.flush();
  assert.deepEqual(writes(world), ['POST entries']);
  assert.deepEqual(world.log[0][1], {
    type: 'publicTransport',
    stations: 3,
    enteredAt: iso(START),
    leftAt: iso(START + 8 * MINUTE),
    clientKey: 'page-2',
    memberId: 40,
  });
});

test('a lost answer makes no second entry; what changed since is corrected', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = () => 'lost';
  await page.enter('publicTransport', { stations: 1 });
  assert.equal(world.entries.length, 1);
  world.connection = offline;

  // A read shows the stored entry before the queue was sent: it is one entry, not two.
  page.transport = world.document();
  assert.equal(page.view().entries.length, 1);
  assert.equal(page.view().open.notSent, true);
  assert.equal(page.view().types[0].total.used, 1);

  world.now += 5 * MINUTE;
  await page.leave({ stations: 4 });
  assert.equal(page.view().open, null);
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [['publicTransport', 0, 5, 4]]);
  assert.deepEqual(writes(world), ['POST entries', 'POST entries', 'POST entries/100/leave']);
  assert.equal(page.notes(), null);
});

test('a lost answer with other stations since then is corrected through their endpoint', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = () => 'lost';
  await page.enter('publicTransport', { stations: 1 });
  world.connection = offline;
  await page.setStations(6);
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [['publicTransport', 0, null, 6]]);
  assert.deepEqual(world.log.at(-1), [
    'PUT entries/100/stations',
    { stations: 6, expectedStations: 1 },
  ]);
});

test("a correction by the operator after a lost answer stays; other times are the member's to check", async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = () => 'lost';
  await page.enter('publicTransport', { stations: 1 });
  Object.assign(world.entries[0], { stations: 5, leftAt: iso(START + MINUTE) });
  world.connection = offline;
  world.now += 10 * MINUTE;
  await page.leave();
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [['publicTransport', 0, 1, 5]]);
  assert.deepEqual(
    page.notes().notices.map((notice) => notice.reason),
    ['differs'],
  );
  page.instance.dismiss(page.notes().notices[0].id);
  assert.equal(page.notes(), null);
});

test('a lost answer to Leave and to saving stations is harmless', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('publicTransport');
  world.connection = () => 'lost';
  world.now += MINUTE;
  await page.setStations(2);
  world.now += MINUTE;
  await page.leave();
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [['publicTransport', 0, 2, 2]]);
  assert.equal(page.notes(), null);
});

test('a first attempt that arrives long after the phone gave up keeps the time of the tap', async () => {
  const world = createWorld();
  const page = openPage(world);
  const held = [];
  world.connection = ({ method, url, body }) => {
    if (method !== 'GET') held.push({ method, url, body });
    return 'offline';
  };
  await page.enter('building');
  world.connection = offline;
  world.now += 20000;
  await page.leave();
  // The connection is back: the old request arrives first, then what was saved.
  world.now += 25000;
  world.connection = online;
  assert.equal((await world.request(held[0])).status, 200);
  await page.flush();
  assert.deepEqual(times(world), [['building', 0, 20 / 60, null]]);
  assert.equal(page.notes(), null);
});

test('the next tap follows a ride whose first attempt arrived after it', async () => {
  const world = createWorld();
  const page = openPage(world);
  const held = [];
  world.connection = (sent) => {
    held.push(sent);
    return 'offline';
  };
  await page.enter('publicTransport', { stations: 2 });
  world.connection = offline;
  world.now += 9000;
  await page.enter('taxi');
  // Not late enough for the time of the tap: the ride starts 4 s after the taxi.
  world.now += 4000;
  world.connection = online;
  assert.equal((await world.request(held[0])).status, 200);
  await page.flush();
  assert.equal(page.notes(), null);
  const [ride, taxi] = world.entries;
  assert.equal(ride.enteredAt, iso(START + 13000));
  assert.deepEqual([ride.leftAt, taxi.enteredAt], Array(2).fill(iso(START + 13001)));
  assert.equal(taxi.leftAt, null);
});

test('a number of stations the operator corrected since the tap stays, and the member is told', async () => {
  const world = createWorld();
  const page = openPage(world);
  const told = () => {
    const { notices } = page.notes();
    notices.forEach((notice) => page.instance.dismiss(notice.id));
    return notices.map((notice) => notice.reason);
  };
  await page.enter('publicTransport', { stations: 3 });
  // The number arrives, but not the answer; then the operator corrects it.
  world.connection = () => 'lost';
  await page.setStations(5);
  world.entries[0].stations = 7;
  world.connection = online;
  await page.flush();
  assert.equal(world.entries[0].stations, 7);
  assert.deepEqual(told(), ['differs']);

  // This one never arrived; the page cannot tell the difference.
  page.transport = world.document();
  world.connection = offline;
  await page.setStations(8);
  world.entries[0].stations = 6;
  world.connection = online;
  await page.flush();
  assert.equal(world.entries[0].stations, 6);
  assert.deepEqual(told(), ['differs']);

  // Leaving does not bring an outdated number along either.
  page.transport = world.document();
  world.connection = offline;
  world.now += MINUTE;
  await page.leave({ stations: 9 });
  world.entries[0].stations = 2;
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [['publicTransport', 0, 1, 2]]);
  assert.deepEqual(told(), ['differs']);
});

test('changing lines does not replace a number of stations the operator corrected', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('publicTransport', { stations: 1 });
  // The ride's number arrives without its answer, and goes along with the change of line.
  world.connection = () => 'lost';
  await page.setStations(3);
  world.connection = offline;
  world.now += 5 * MINUTE;
  await page.enter('publicTransport', { leaveStations: 4 });
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [
    ['publicTransport', 0, 5, 4],
    ['publicTransport', 5, null, null],
  ]);
  assert.equal(page.notes(), null);

  page.transport = world.document();
  world.connection = offline;
  world.now += 5 * MINUTE;
  await page.enter('taxi', { leaveStations: 2 });
  world.entries[1].stations = 6;
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world).slice(1), [
    ['publicTransport', 5, 10, 6],
    ['taxi', 10, null, null],
  ]);
  assert.deepEqual(
    page.notes().notices.map((notice) => notice.reason),
    ['differs'],
  );
});

test('an older number of stations that arrives late does not replace the newer one', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('publicTransport', { stations: 3 });
  const held = [];
  world.connection = (sent) => {
    held.push(sent);
    return 'offline';
  };
  await page.setStations(5);
  await page.setStations(6);
  world.connection = online;
  await page.flush();
  assert.equal(world.entries[0].stations, 6);
  assert.equal((await world.request(held[0])).status, 422);
  assert.equal(world.entries[0].stations, 6);
});

test('an entry that was deleted or changed meanwhile does not take the next one with it', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('publicTransport');
  world.connection = offline;
  world.now += 5 * MINUTE;
  await page.enter('taxi', { leaveStations: 4 });
  world.entries = [];
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [['taxi', 5, null, null]]);
  assert.equal(page.notes(), null);

  page.transport = world.document();
  world.now += MINUTE;
  await page.enter('publicTransport');
  world.connection = offline;
  world.now += MINUTE;
  await page.enter('building', { leaveStations: 4 });
  world.entries[1].type = 'hitchhiking';
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world).slice(1), [
    ['hitchhiking', 6, 7, null],
    ['building', 7, null, null],
  ]);
  assert.equal(page.notes(), null);
});

test('a tap is never carried out for another account that signed in on another page', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.member = 41;
  assert.deepEqual(await page.enter('taxi'), { ok: true, saved: true });
  assert.deepEqual(world.entries, []);
  assert.equal(page.transport.memberId, 40);
  assert.equal(page.notes().waiting, 1);
  world.member = 40;
  await page.flush();
  assert.deepEqual(times(world), [['taxi', 0, null, null]]);
});

test('a refused ride that ended another entry ends it when it is entered again', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('building');
  world.connection = offline;
  world.now += 10 * MINUTE;
  await page.enter('publicTransport', { stations: 2 });
  world.now += 8 * MINUTE;
  await page.leave();
  // The game was stopped in between and started again after the tap.
  world.runningSince = START + 12 * MINUTE;
  world.connection = online;
  await page.flush();
  const [{ item, again }] = page.notes().refused;
  assert.deepEqual([item.refusal.code, again], ['notRunning', 'enter']);

  const view = page.view();
  assert.equal(item.leave.entryId, view.open.id);
  const start = enterTime(view, {
    when: 'other',
    time: '-',
    original: { time: '-', at: START + 12 * MINUTE },
  });
  const left = { time: '-', at: Date.parse(item.leftAt) };
  const end = { enteredAt: start.at, time: '-', original: left };
  assert.equal(leaveTime(view, end).problem.code, 'overlap');
  assert.deepEqual(leaveTime(view, { ...end, leaving: view.open }), { at: left.at, problem: null });
  assert.deepEqual(
    await page.enter('publicTransport', {
      stations: 2,
      now: false,
      enteredAt: start.at,
      leftAt: left.at,
      leave: view.open,
      replaces: item.id,
    }),
    { ok: true },
  );
  assert.deepEqual(times(world), [
    ['building', 0, 12, null],
    ['publicTransport', 12, 18, 2],
  ]);
  assert.equal(page.notes(), null);
});

test('changing lines offline: the open ride of the server ends with the new one, in one request', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('publicTransport', { stations: 1 });
  world.connection = offline;
  world.now += 5 * MINUTE;
  await page.setStations(3);
  world.now += 5 * MINUTE;
  await page.enter('publicTransport', { stations: 2 });
  const view = page.view();
  assert.deepEqual(
    view.entries.map((entry) => [entry.open, entry.stations, entry.countedSeconds, entry.notSent]),
    [
      [true, 2, 0, true],
      [false, 3, 600, true],
    ],
  );
  world.connection = online;
  await page.flush();
  assert.deepEqual(world.log.slice(1), [
    [
      'POST entries',
      {
        type: 'publicTransport',
        stations: 2,
        enteredAt: iso(START + 10 * MINUTE),
        clientKey: 'page-4',
        leave: { entryId: 100, stations: 3 },
        memberId: 40,
      },
    ],
  ]);
  assert.deepEqual(times(world), [
    ['publicTransport', 0, 10, 3],
    ['publicTransport', 10, null, 2],
  ]);
});

test('several changes of line offline: finished rides first, then the open one', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = offline;
  await page.enter('publicTransport', { stations: 1 });
  world.now += 5 * MINUTE;
  await page.enter('publicTransport', { stations: 2, leaveStations: 4 });
  world.now += 5 * MINUTE;
  await page.enter('building');
  assert.equal(page.view().open.type, 'building');
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [
    ['publicTransport', 0, 5, 4],
    ['publicTransport', 5, 10, 2],
    ['building', 10, null, null],
  ]);
  assert.equal(world.log.length, 3);
});

test('stations of a ride the server knows, changed offline, before and after it ended', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('publicTransport', { stations: 1 });
  world.now += MINUTE;
  world.connection = offline;
  await page.leave();
  await page.setStations(5, page.view().entries[0]);
  await page.enter('taxi');
  await page.setStations(6, page.view().entries[1]);
  assert.equal(page.view().entries[1].stations, 6);
  assert.equal(page.view().types[0].total.used, 6);
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [
    ['publicTransport', 0, 1, 6],
    ['taxi', 1, null, null],
  ]);
  await page.setStations(null, page.view().entries[1]);
  assert.equal(world.entries[0].stations, null);
});

test('a cleared number of stations stays cleared when the line changes', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('publicTransport', { stations: 4 });
  world.connection = offline;
  world.now += MINUTE;
  await page.setStations(null);
  await page.enter('publicTransport');
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [
    ['publicTransport', 0, 1, null],
    ['publicTransport', 1, null, null],
  ]);
});

test('502, 503, 504 and a login page are no answer of the game; a 422, 403, 404 or 409 is', async () => {
  for (const status of [401, 408, 429, 502, 503, 504, 522]) {
    const world = createWorld();
    const page = openPage(world);
    world.connection = () => status;
    assert.deepEqual(await page.enter('taxi'), { ok: true, saved: true }, String(status));
    world.connection = online;
    await page.flush();
    assert.equal(world.entries.length, 1);
  }
  assert.deepEqual(readAnswer({ status: 200, body: '<html>Wi-Fi</html>' }), { unsent: true });
  assert.deepEqual(readAnswer({ status: 200, body: '{}' }), { unsent: true });
  assert.equal(readAnswer({ status: 403, body: 'x' }).refusal.code, 'noAccess');
  assert.equal(readAnswer({ status: 404, body: 'x' }).refusal.code, 'gone');
  for (const status of [400, 409, 500]) {
    const { refusal } = readAnswer({ status, body: 'java.lang.Exception at' });
    assert.equal(refusalText(t, refusal), 'That did not work. Please try again.');
  }
  const { refusal } = readAnswer({
    status: 422,
    body: '{"message":"m","errors":[{"code":"caught","message":"x"}]}',
  });
  assert.equal(refusal.code, 'caught');
});

test('a refused tap in the middle: the reason shows, independent taps go on', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = offline;
  await page.enter('taxi');
  world.now += 5 * MINUTE;
  await page.leave();
  world.now += 5 * MINUTE;
  await page.enter('building');
  // The operator added an entry in the time of the taxi.
  world.entries.push({
    id: 50,
    type: 'publicTransport',
    enteredAt: iso(START + MINUTE),
    leftAt: iso(START + 2 * MINUTE),
    stations: 1,
    createdBy: 'operator',
  });
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [
    ['publicTransport', 1, 2, 1],
    ['building', 10, null, null],
  ]);
  const { refused, waiting } = page.notes();
  assert.equal(waiting, 0);
  assert.equal(refused.length, 1);
  assert.equal(refused[0].again, 'enter');
  assert.equal(refused[0].item.refusal.code, 'overlap');
  assert.equal(
    tapText(t, refused[0].item),
    `Enter · Taxi ${formatClock(iso(START))}–${formatClock(iso(START + 5 * MINUTE))}`,
  );
  assert.equal(page.view().entries.length, 2, 'a refused tap is no entry');

  // Entered again with other times, it takes the place of the refused one.
  const again = await page.enter('taxi', {
    now: false,
    enteredAt: START + 2 * MINUTE,
    leftAt: START + 5 * MINUTE,
    leave: null,
    replaces: refused[0].item.id,
  });
  assert.deepEqual(again, { ok: true });
  assert.equal(page.notes(), null);
  assert.deepEqual(times(world).at(-1), ['taxi', 2, 5, null]);
});

test('taps that build on a refused one wait until the member has dealt with it', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('taxi');
  world.connection = offline;
  world.now += 5 * MINUTE;
  await page.leave();
  world.now += 5 * MINUTE;
  await page.enter('building');
  // The operator corrected the start of the taxi: it began after the saved end.
  world.entries[0].enteredAt = iso(START + 7 * MINUTE);
  world.connection = online;
  await page.flush();
  let notes = page.notes();
  assert.deepEqual([notes.waiting, notes.refused.length, notes.held], [0, 1, true]);
  assert.equal(notes.refused[0].again, 'leave');
  assert.equal(notes.refused[0].item.refusal.code, 'order');
  assert.deepEqual(writes(world), ['POST entries', 'POST entries/100/leave'], 'no Enter was sent');

  // Left again at a later time: it is sent before the tap that waits for it.
  const entry = page.view().entries.find((item) => item.id === 100);
  await page.tap({
    kind: 'leave',
    entry,
    stations: null,
    leftAt: START + 8 * MINUTE,
    replaces: notes.refused[0].item.id,
  });
  await page.flush();
  assert.deepEqual(times(world), [
    ['taxi', 7, 8, null],
    ['building', 10, null, null],
  ]);
  notes = page.notes();
  assert.equal(notes, null);
});

test('a discarded refusal frees the taps behind it, which then get their own reason', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('taxi');
  world.connection = offline;
  world.now += 5 * MINUTE;
  await page.leave();
  await page.enter('building');
  world.entries[0].enteredAt = iso(START + 7 * MINUTE);
  world.connection = online;
  await page.flush();
  page.instance.discard(page.notes().refused[0].item.id);
  await page.flush();
  const { refused, held } = page.notes();
  assert.deepEqual([refused.length, held], [1, false]);
  assert.equal(refused[0].item.refusal.code, 'openEntry');
});

test('a tap on an entry the operator deleted says so and does not stop the others', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('taxi');
  world.connection = offline;
  world.now += MINUTE;
  await page.leave();
  await page.enter('building');
  world.entries = [];
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [['building', 1, null, null]]);
  const [{ item, again }] = page.notes().refused;
  assert.deepEqual([item.refusal.code, again], ['gone', null]);
});

test('a caught person learns that a saved tap was refused', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = offline;
  await page.enter('taxi');
  world.caught = true;
  world.connection = online;
  await page.flush();
  assert.equal(page.notes().refused[0].item.refusal.code, 'caught');
  assert.equal(world.entries.length, 0);
});

test('a restart of the page loses nothing, not even a tap whose first attempt was still running', async () => {
  const world = createWorld();
  const first = openPage(world, { name: 'first' });
  world.connection = () => new Promise(() => {});
  first.enter('taxi');
  await settle();
  assert.equal(first.view().open, null, 'on its way: the card waits for the answer');

  world.connection = offline;
  const { storage } = first;
  const second = openPage(world, { storage, name: 'second' });
  assert.equal(second.notes(), null, 'the other page may still get its answer');
  world.now += 5 * MINUTE;
  assert.equal(second.view().open.notSent, true);
  await second.leave();
  world.connection = online;
  await second.flush();
  assert.deepEqual(times(world), [['taxi', 0, 5, null]]);
});

test('a tap while the queue is being sent joins it', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = offline;
  await page.enter('publicTransport', { stations: 1 });
  let answer;
  world.connection = ({ method }) =>
    method === 'GET'
      ? 'ok'
      : new Promise((resolve) => {
          answer = () => resolve('ok');
        });
  const flushed = page.flush();
  await settle();
  assert.ok(answer, 'the Enter is on its way');
  world.now += 2 * MINUTE;
  assert.deepEqual(await page.leave({ stations: 3 }), { ok: true, saved: true });
  assert.deepEqual(await page.enter('taxi'), { ok: true, saved: true });
  world.connection = online;
  answer();
  await flushed;
  assert.deepEqual(times(world), [
    ['publicTransport', 0, 2, 3],
    ['taxi', 2, null, null],
  ]);
  assert.equal(world.log.filter(([name]) => name === 'POST entries').length, 2);
  assert.equal(page.notes(), null);
});

for (const [connection, how] of [
  ['ok', 'arrives'],
  ['lost', 'arrives without an answer'],
  ['offline', 'does not arrive'],
]) {
  test(`a tap on the same entry while a slow first attempt ${how} is not lost`, async () => {
    const world = createWorld();
    const page = openPage(world);
    await page.enter('publicTransport', { stations: 2 });
    world.now += 5 * MINUTE;
    let answer;
    world.connection = ({ method }) =>
      method === 'GET'
        ? 'ok'
        : new Promise((resolve) => {
            answer = () => resolve(connection);
          });
    // The card still shows the open ride, for example after a look at the map, or on another page.
    const { open } = page.view();
    const left = page.leave({ stations: 3 });
    await settle();
    world.now += 3000;
    assert.deepEqual(await page.setStations(5, open), { ok: true, saved: true });
    assert.deepEqual(await page.enter('taxi', { leave: null }), { ok: true, saved: true });
    world.connection = online;
    answer();
    assert.equal((await left).ok, true);
    await page.flush();
    assert.deepEqual(times(world), [
      // A request that arrived has the server's time, not that of the tap.
      ['publicTransport', 0, connection === 'offline' ? 5 : 5 + 3 / 60, 5],
      ['taxi', 5 + 3 / 60, null, null],
    ]);
    assert.equal(page.notes(), null);
  });
}

test('a tap on the same entry while its slow first attempt is refused stays, with the reason', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('publicTransport', { stations: 2 });
  world.now += 5 * MINUTE;
  let answer;
  world.connection = ({ method }) =>
    method === 'GET'
      ? 'ok'
      : new Promise((resolve) => {
          answer = () => resolve('ok');
        });
  const { open } = page.view();
  const left = page.leave();
  await settle();
  assert.deepEqual(await page.setStations(5, open), { ok: true, saved: true });
  world.caught = true;
  world.connection = online;
  answer();
  assert.equal((await left).refusal.code, 'caught');
  assert.equal(page.notes().refused.length, 1);
  assert.equal(page.notes().refused[0].item.stations, 5);
});

for (const [name, locksOf] of [
  ['Web Locks', () => createLocks()],
  ['a lease in the storage', () => null],
]) {
  test(`two open pages with ${name}: one sends, both show the same`, async () => {
    const world = createWorld();
    const storage = createStorage();
    const locks = locksOf();
    const options = { storage, locks, delay: () => settle() };
    const first = openPage(world, { ...options, name: 'first' });
    const second = openPage(world, { ...options, name: 'second' });
    world.connection = offline;
    await first.enter('publicTransport');
    second.instance.storageChanged(queueKey(ANNA));
    assert.equal(second.view().open.notSent, true);
    world.now += 3 * MINUTE;
    await second.leave({ stations: 2 });
    first.instance.storageChanged(queueKey(ANNA));
    assert.equal(first.view().open, null);

    world.connection = online;
    world.log = [];
    await Promise.all([first.flush(), second.flush()]);
    assert.deepEqual(writes(world), ['POST entries']);
    assert.deepEqual(times(world), [['publicTransport', 0, 3, 2]]);
    first.instance.storageChanged(queueKey(ANNA));
    second.instance.storageChanged(null);
    for (const page of [first, second]) {
      assert.equal(page.notes(), null);
      // The page that did not send has not read the entry yet, and still shows it.
      assert.deepEqual(
        page.view().entries.map((entry) => [entry.stations, entry.notSent]),
        [[2, false]],
      );
    }
  });
}

test('a lease left by a closed page runs out', async () => {
  const world = createWorld();
  const page = openPage(world, { getLocks: () => undefined });
  world.connection = offline;
  await page.enter('taxi');
  world.connection = online;
  page.storage.setItem(
    `gameTransportSender:${queueKey(ANNA)}`,
    JSON.stringify({ owner: 'other', until: world.now + 10000 }),
  );
  await page.flush();
  assert.equal(world.entries.length, 0);
  world.now += 11000;
  await page.flush();
  assert.equal(world.entries.length, 1);
});

test('a reset discards the taps of the old game with a message, not those of the new one', async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('taxi');
  world.connection = offline;
  world.now += MINUTE;
  await page.leave();
  await page.enter('building');
  world.now += 10 * MINUTE;
  world.entries = [];
  world.generation = NEXT_GENERATION;
  world.resetAt = iso(world.now);
  world.runningSince = world.now + MINUTE;
  world.log = [];
  world.now += 20 * MINUTE;
  world.connection = online;
  await page.flush();
  assert.deepEqual(world.log, [], 'nothing of the old game was sent');
  const { notices, waiting, refused } = page.notes();
  assert.deepEqual([waiting, refused.length, notices.length], [0, 0, 1]);
  assert.equal(notices[0].reason, 'reset');
  assert.deepEqual(
    notices[0].taps.map((item) => [item.type, item.kind]),
    [
      ['taxi', 'change'],
      ['building', 'enter'],
    ],
  );
  assert.equal(page.view().entries.length, 0);
});

test('a tap after the reset counts, although this page did not know about it yet', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = offline;
  world.generation = NEXT_GENERATION;
  world.resetAt = iso(world.now + MINUTE);
  world.now += 5 * MINUTE;
  page.instance.open(ANNA, {
    onChange: (queue) => {
      page.queue = queue;
    },
    generation: () => GENERATION,
  });
  await page.enter('taxi');
  world.connection = online;
  await page.flush();
  assert.deepEqual(times(world), [['taxi', 5, null, null]]);
});

test('an unknown generation is no reset: the server decides', async () => {
  const world = createWorld();
  const page = openPage(world, { generation: null });
  page.instance.open(ANNA, {
    onChange: (queue) => {
      page.queue = queue;
    },
    generation: () => null,
  });
  world.connection = offline;
  await page.enter('taxi');
  world.now += MINUTE;
  // The server started its first generation in the middle of the game.
  world.resetAt = iso(world.now);
  world.connection = online;
  await page.flush();
  assert.equal(world.entries.length, 1);
});

test('nothing is sent when the server knows another member, or can not say whether there was a reset', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = offline;
  await page.enter('taxi');
  world.connection = online;
  world.member = 41;
  await page.flush();
  world.member = 40;
  world.connection = ({ url }) => (url.includes('notifications') ? 503 : 'ok');
  await page.flush();
  assert.deepEqual(world.log, []);
  assert.equal(page.notes().waiting, 1);
});

test('another account discards the taps, and both people are told', async () => {
  const world = createWorld();
  const storage = createStorage();
  const anna = openPage(world, { storage, name: 'anna' });
  world.connection = offline;
  await anna.enter('taxi');
  anna.instance.open(null);

  const ben = openPage(world, {
    storage,
    name: 'ben',
    member: { userId: 6, gameSessionId: 3, memberId: 41 },
  });
  assert.deepEqual(
    ben.notes().notices.map(({ reason, count, taps }) => [reason, count, taps.length]),
    [['account', 1, 0]],
    'whose tap it was stays private',
  );
  ben.instance.open(null);

  const again = openPage(world, { storage, name: 'again' });
  assert.deepEqual(
    again.notes().notices.map(({ reason, count, taps }) => [reason, count, taps[0].type]),
    [['account', 1, 'taxi']],
  );
  assert.equal(again.notes().waiting, 0);
});

test('another game of the same account discards the taps of the one before', async () => {
  const world = createWorld();
  const storage = createStorage();
  const page = openPage(world, { storage });
  world.connection = offline;
  await page.enter('taxi');
  const other = openPage(world, {
    storage,
    name: 'other',
    member: { ...ANNA, gameSessionId: 4, memberId: 60 },
  });
  assert.equal(other.notes().notices[0].reason, 'session');
  assert.equal(storage.getItem(queueKey(ANNA)), null);

  // The same session with another member of this account.
  await other.enter('taxi');
  const member = openPage(world, {
    storage,
    name: 'member',
    member: { ...ANNA, gameSessionId: 4, memberId: 61 },
  });
  assert.equal(member.notes().waiting, 0);
  assert.equal(member.notes().notices.length, 2);
});

test('a storage that is missing, full or forbidden: the page keeps the tap and says so', async () => {
  const full = createStorage();
  full.setItem = () => {
    throw new Error('QuotaExceededError');
  };
  const forbidden = () => {
    throw new Error('SecurityError');
  };
  for (const getStorage of [() => undefined, () => full, forbidden]) {
    const world = createWorld();
    const page = openPage(world, { getStorage });
    assert.deepEqual(await page.enter('taxi'), { ok: true }, 'with a connection all is as usual');
    world.now += MINUTE;
    world.connection = offline;
    assert.deepEqual(await page.leave(), { ok: true, saved: true });
    assert.equal(page.notes().unsaved, true);
    assert.equal(page.view().open, null);
    world.connection = online;
    await page.flush();
    assert.deepEqual(times(world), [['taxi', 0, 1, null]]);
    assert.equal(page.notes(), null);
  }
});

test('damaged data is left out with a notice; valid items stay', () => {
  for (const text of ['{', 'null', '[]', '{"version":2,"items":[],"notices":[]}', '"x"']) {
    const queue = parseQueue(text, 40);
    assert.deepEqual(queue.items, []);
    assert.deepEqual(
      queue.notices.map((notice) => notice.reason),
      ['damaged'],
    );
  }
  assert.deepEqual(parseQueue(null, 40), emptyQueue(40));

  const good = addTap(emptyQueue(40), {
    kind: 'enter',
    type: 'publicTransport',
    stations: 2,
    now: true,
    at: START,
    clientKey: 'k1',
    generation: GENERATION,
  });
  assert.deepEqual(parseQueue(JSON.stringify(good)), good, 'nothing is lost by storing');
  const [item] = good.items;
  const broken = [
    null,
    { ...item, id: 'a b' },
    { ...item, id: 'x1', type: 'boat' },
    { ...item, id: 'x2', enteredAt: 'soon' },
    { ...item, id: 'x3', stations: -1 },
    { ...item, id: 'x4', state: 'lost' },
    { ...item, id: 'x5', kind: 'change', entryId: null },
    { ...item, id: 'x6', leave: { entryId: 'y' } },
    { ...item, leftAt: iso(START + 1) },
  ];
  const queue = parseQueue(JSON.stringify({ ...good, items: [item, ...broken] }));
  assert.deepEqual(queue.items, [item]);
  assert.equal(queue.notices[0].reason, 'damaged');
});

test('a damaged queue does not stop the page', async () => {
  const world = createWorld();
  const storage = createStorage();
  storage.setItem(queueKey(ANNA), '{"version":1,"items":[{}');
  const page = openPage(world, { storage });
  assert.equal(page.notes().notices[0].id, 'damaged');
  assert.deepEqual(await page.enter('taxi'), { ok: true });
  page.instance.dismiss('damaged');
  assert.equal(page.notes(), null);
  assert.equal(storage.values.size, 0);
});

test("times that collide only because the two clocks differ don't refuse a tap", async () => {
  const world = createWorld();
  const page = openPage(world);
  await page.enter('taxi');
  // The answer to Leave is lost, and the page's clock is 2 s behind the server's.
  world.now += MINUTE;
  world.connection = () => 'lost';
  await page.leave({ at: world.now - 2000 });
  world.connection = offline;
  world.now += 500;
  await page.enter('building', { at: world.now - 2000 });
  world.connection = online;
  await page.flush();
  assert.equal(page.notes(), null);
  assert.equal(world.entries[1].enteredAt, world.entries[0].leftAt);
});

test('a change of mind within the difference of the clocks is no refusal', async () => {
  const world = createWorld();
  const page = openPage(world);
  // The phone's idea of the server's time is 5 s behind.
  const behind = () => ({ at: world.now - 5000, enteredAt: world.now - 5000 });
  await page.enter('taxi', behind());
  world.connection = offline;
  world.now += 4000;
  await page.enter('publicTransport', behind());
  world.now += 500;
  await page.leave({ at: world.now - 5000 });
  world.connection = online;
  await page.flush();
  assert.equal(page.notes(), null);
  const [taxi, ride] = world.entries;
  assert.deepEqual(
    [taxi.leftAt, ride.enteredAt],
    [iso(Date.parse(taxi.enteredAt) + 1), taxi.leftAt],
  );
  assert.ok(Date.parse(ride.leftAt) > Date.parse(ride.enteredAt));
});

test('the Now panel shows the same open entry as the card', async () => {
  const world = createWorld();
  const page = openPage(world);
  world.connection = offline;
  await page.enter('publicTransport', { stations: 10 });
  const { rows } = nowRows({
    role: 'player',
    memberId: 40,
    status: {},
    running: true,
    now: world.now,
    transport: page.transport,
    transportQueue: page.queue,
  });
  const { title, detail } = nowText(t, rows[0]);
  assert.equal(title, `Public transport since ${formatClock(iso(START))}`);
  assert.equal(detail, 'Not sent yet · 10 of 9 stations');
  assert.equal(rows[0].severity, 'red');
});

test('only one run at a time, and none without taps', async () => {
  const world = createWorld();
  const page = openPage(world, { member: null });
  // The first status can come before the queue is open.
  await page.flush();
  page.open(ANNA);
  await page.flush();
  assert.equal(world.requests, 0);
  world.connection = offline;
  await page.enter('taxi');
  world.connection = online;
  await Promise.all([page.flush(), page.flush(), page.flush()]);
  assert.deepEqual(writes(world), ['POST entries']);
  page.instance.open(null);
  await page.flush();
  assert.deepEqual(await page.enter('taxi'), { ok: false, refusal: { code: 'changed' } });
});

test('random taps over a bad connection, two pages and restarts end like over a good one', async () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    let state = seed;
    const random = () => {
      state = (state * 48271) % 2147483647;
      return state / 2147483647;
    };
    const pick = (values) => values[Math.floor(random() * values.length)];
    const world = createWorld();
    const storage = createStorage();
    const locks = seed % 2 ? createLocks() : null;
    let opened = 0;
    const open = () => {
      opened += 1;
      return openPage(world, {
        storage,
        locks,
        name: `p${opened}`,
        delay: () => settle(),
      });
    };
    const pages = [open(), open()];
    // What the member did, with the time of each tap.
    const wanted = [];
    let quality = 'bad';
    world.connection = () => {
      if (quality === 'good') return 'ok';
      const result = pick(['ok', 'ok', 'offline', 'lost', 502]);
      world.now += Math.floor(random() * (result === 'ok' ? 500 : 7000));
      return result;
    };
    for (let step = 0; step < 12; step += 1) {
      world.now += 20000 + Math.floor(random() * 5 * MINUTE);
      const index = Math.floor(random() * 2);
      if (random() < 0.15) {
        pages[index].instance.open(null);
        pages[index] = open();
      }
      const page = pages[index];
      page.transport = world.document();
      page.instance.storageChanged(null);
      const view = page.view();
      const last = wanted.at(-1);
      const ride = last?.type === 'publicTransport';
      assert.equal(view.entries.length, wanted.length, `seed ${seed}: entries shown`);
      assert.equal(Boolean(view.open), Boolean(last && !last.left), `seed ${seed}: open shown`);
      const action = pick(['enter', 'enter', 'leave', 'stations']);
      const stations = Math.floor(random() * 9);
      let result = null;
      if (action === 'enter') {
        const type = pick(['publicTransport', 'publicTransport', 'taxi', 'building']);
        const entry = { type, entered: world.now, left: null, stations: null };
        if (type === 'publicTransport' && random() < 0.5) entry.stations = stations;
        if (view.open) last.left = world.now;
        wanted.push(entry);
        result = await page.enter(type, { stations: entry.stations });
      } else if (action === 'leave' && view.open) {
        last.left = world.now;
        if (ride) last.stations = stations;
        result = await page.leave({ stations: ride ? stations : null });
      } else if (action === 'stations' && ride) {
        last.stations = random() < 0.2 ? null : stations;
        result = await page.setStations(last.stations, view.entries[0]);
      }
      if (result) assert.equal(result.ok, true, `seed ${seed}`);
      if (random() < 0.4) await Promise.all(pages.map((item) => item.flush()));
      await Promise.all(pages.map((item) => item.flush()));
    }
    quality = 'good';
    world.now += MINUTE;
    await pages[0].flush();
    pages[0].instance.storageChanged(null);
    assert.equal(pages[0].notes(), null, `seed ${seed}: nothing waits, nothing was refused`);
    const stored = world.entries
      .slice()
      .sort((a, b) => Date.parse(a.enteredAt) - Date.parse(b.enteredAt));
    assert.deepEqual(
      stored.map((entry) => [entry.type, entry.leftAt === null, entry.stations]),
      wanted.map((entry) => [entry.type, entry.left === null, entry.stations]),
      `seed ${seed}`,
    );
    // Only a first attempt that arrived without its answer has the server's time instead of the tap's.
    stored.forEach((entry, position) => {
      const { entered, left } = wanted[position];
      const near = (value, time) => Math.abs(Date.parse(value) - time) <= 7000;
      assert.ok(near(entry.enteredAt, entered), `seed ${seed}: entered`);
      assert.ok(left === null || near(entry.leftAt, left), `seed ${seed}: left`);
    });
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { createSentPings, SENT_REFRESH_MS } from './sentPingsStore.js';

const START = Date.parse('2026-12-29T14:00:00Z');
const ANNA = { gameSessionId: 3, memberId: 12, role: 'player' };
const BEN = { gameSessionId: 3, memberId: 13, role: 'supporter' };

const settle = async () => {
  for (let index = 0; index < 50; index += 1) await Promise.resolve();
};

const entry = (minutes, changes = {}) => ({
  kind: 'manual',
  live: false,
  startedAt: new Date(START + minutes * 60000).toISOString(),
  places: [
    {
      audiences: ['hunters'],
      sentAt: new Date(START + minutes * 60000).toISOString(),
      latitude: 47,
      longitude: 8,
    },
  ],
  ...changes,
});

/** A store with a clock, one timer at a time and a server that answers `pages(before)`. */
const setup = (pages = () => ({ entries: [], more: false })) => {
  let time = START;
  let timer = null;
  const calls = [];
  let member = ANNA;
  let status = 200;
  let hold = null;
  const store = createSentPings({
    now: () => time,
    setTimer: (run, delay) => {
      assert.equal(timer, null, 'one timer at a time');
      timer = { run, at: time + delay };
      return timer;
    },
    clearTimer: (value) => {
      if (timer === value) timer = null;
    },
    request: async (url, { signal }) => {
      const before = new URL(url, 'http://x').searchParams.get('before');
      const answered = { ...pages(before), latest: [] };
      const owner = member;
      calls.push({ at: time - START, before, signal });
      if (hold) await hold;
      return {
        ok: status === 200,
        status,
        json: async () => ({
          gameSessionId: owner.gameSessionId,
          memberId: owner.memberId,
          ...answered,
        }),
      };
    },
  });
  return {
    store,
    calls,
    times: () => calls.map((call) => call.at),
    as: (value) => (member = value),
    answers: (value) => (status = value),
    holdUntil: (value) => (hold = value),
    timer: () => timer,
    advance: async (milliseconds) => {
      const end = time + milliseconds;
      while (timer && timer.at <= end) {
        const due = timer;
        time = due.at;
        timer = null;
        due.run();
        await settle();
      }
      time = end;
    },
  };
};

test('asks only for a player or supporter, and only while something shows the pings', async () => {
  const { store, calls } = setup();
  const release = store.attach();
  await settle();
  store.open({ ...ANNA, role: 'hunter' });
  store.open({ ...ANNA, role: 'spectator' });
  store.open(null);
  await settle();
  assert.equal(calls.length, 0);
  store.open(ANNA);
  await settle();
  assert.equal(calls.length, 1);
  assert.deepEqual(store.getState().data.entries, []);
  release();
  store.refresh();
  await settle();
  assert.equal(calls.length, 1);
});

test('many announcements give one request every five seconds and a last one', async () => {
  const phone = setup();
  phone.store.open(ANNA);
  phone.store.attach();
  await settle();
  for (let index = 0; index < 12; index += 1) {
    await phone.advance(1000);
    phone.store.refresh();
    await settle();
  }
  await phone.advance(60000);
  assert.deepEqual(
    phone.times(),
    [0, 1, 2, 3].map((count) => count * SENT_REFRESH_MS),
  );
  assert.equal(phone.timer(), null, 'nothing repeats by itself');
});

test('an announcement during a request is made up for', async () => {
  const phone = setup();
  let answer;
  phone.holdUntil(new Promise((resolve) => (answer = resolve)));
  phone.store.open(ANNA);
  phone.store.attach();
  phone.store.refresh();
  phone.store.refresh();
  await settle();
  assert.equal(phone.calls.length, 1);
  phone.holdUntil(null);
  answer();
  await settle();
  await phone.advance(SENT_REFRESH_MS);
  assert.deepEqual(phone.times(), [0, SENT_REFRESH_MS]);
});

test('nothing is kept for another member, and a late answer is ignored', async () => {
  const phone = setup(() => ({ entries: [entry(0)], more: false }));
  phone.store.open(ANNA);
  phone.store.attach();
  await settle();
  phone.store.focus({ kind: 'manual' });
  assert.equal(phone.store.getState().data.entries.length, 1);

  let answer;
  phone.holdUntil(new Promise((resolve) => (answer = resolve)));
  await phone.advance(SENT_REFRESH_MS);
  phone.store.refresh();
  await settle();
  phone.as(BEN);
  phone.store.open(BEN);
  assert.equal(phone.store.getState().data, null);
  assert.equal(phone.store.getState().focus, null);
  assert.ok(phone.calls[1].signal.aborted);
  phone.store.open(null);
  answer();
  await settle();
  assert.equal(phone.store.getState().data, null);
  assert.equal(phone.store.getState().memberKey, null);
});

test('further pages load at once, and a refresh keeps them', async () => {
  const pages = {
    first: { entries: [entry(0), entry(-1)], more: true },
    [entry(-1).startedAt]: { entries: [entry(-2)], more: false },
  };
  const phone = setup((before) => pages[before ?? 'first']);
  phone.store.open(ANNA);
  phone.store.attach();
  await settle();
  phone.store.loadMore();
  phone.store.loadMore();
  assert.equal(phone.store.getState().busyMore, true);
  await settle();
  assert.deepEqual(
    phone.calls.map((call) => call.before),
    [null, entry(-1).startedAt],
  );
  assert.equal(phone.store.getState().busyMore, false);
  assert.equal(phone.store.getState().data.entries.length, 3);
  assert.equal(phone.store.getState().data.cursor, null);

  pages.first = { entries: [entry(1), entry(0), entry(-1)], more: true };
  await phone.advance(SENT_REFRESH_MS);
  phone.store.refresh();
  await settle();
  assert.equal(phone.store.getState().data.entries.length, 4);
  phone.store.loadMore();
  await settle();
  assert.equal(phone.calls.length, 3, 'there is no further page');
});

test('a refresh reads as far as a live ping that was still running', async () => {
  const live = (changes) => entry(-60, { kind: 'live', live: true, ...changes });
  const pages = {
    first: { entries: [entry(-1), live()], more: false },
    [entry(-1).startedAt]: { entries: [live({ endedAt: entry(-50).startedAt })], more: false },
  };
  const phone = setup((before) => pages[before ?? 'first']);
  phone.store.open(ANNA);
  phone.store.attach();
  await settle();
  pages.first = { entries: [entry(0), entry(-1)], more: true };
  await phone.advance(SENT_REFRESH_MS);
  phone.store.refresh();
  await settle();
  const { entries } = phone.store.getState().data;
  assert.equal(entries.length, 3);
  assert.equal(entries[2].endedAt, entry(-50).startedAt);
});

test('a failure keeps what is shown and is repeated, a refusal clears it', async () => {
  const phone = setup(() => ({ entries: [entry(0)], more: false }));
  phone.store.open(ANNA);
  phone.store.attach();
  await settle();
  phone.answers(500);
  await phone.advance(SENT_REFRESH_MS);
  phone.store.refresh();
  await settle();
  assert.equal(phone.store.getState().failed, true);
  assert.equal(phone.store.getState().data.entries.length, 1);
  phone.answers(200);
  await phone.advance(30000);
  assert.equal(phone.store.getState().failed, false);
  phone.answers(403);
  await phone.advance(SENT_REFRESH_MS);
  phone.store.refresh();
  await settle();
  assert.equal(phone.store.getState().data, null);
  assert.equal(phone.store.getState().failed, true);
});

test('a failed further page is said at the button and can be asked for again', async () => {
  const phone = setup((before) =>
    before ? { entries: [entry(-2)], more: false } : { entries: [entry(0)], more: true },
  );
  phone.store.open(ANNA);
  phone.store.attach();
  await settle();
  phone.answers(500);
  phone.store.loadMore();
  await settle();
  const failed = phone.store.getState();
  assert.equal(failed.failedMore, true);
  assert.equal(failed.failed, false, 'what is shown is still current');
  assert.equal(failed.busyMore, false);
  assert.equal(failed.data.entries.length, 1);
  assert.equal(phone.timer(), null, 'it is not repeated by itself');

  phone.answers(200);
  phone.store.loadMore();
  assert.equal(phone.store.getState().failedMore, false);
  await settle();
  assert.equal(phone.store.getState().failedMore, false);
  assert.equal(phone.store.getState().data.entries.length, 2);
});

test('a further page asked for during a refresh follows it', async () => {
  const pages = {
    first: { entries: [entry(0)], more: true },
    [entry(0).startedAt]: { entries: [entry(-1)], more: false },
  };
  const phone = setup((before) => pages[before ?? 'first']);
  phone.store.open(ANNA);
  phone.store.attach();
  await settle();
  await phone.advance(SENT_REFRESH_MS);

  let answer;
  phone.holdUntil(new Promise((resolve) => (answer = resolve)));
  pages.first = { entries: [entry(1), entry(0)], more: true };
  phone.store.refresh();
  phone.store.loadMore();
  await settle();
  assert.equal(phone.calls.length, 2, 'one request at a time');
  assert.equal(phone.store.getState().busyMore, true);
  phone.holdUntil(null);
  answer();
  await settle();
  assert.deepEqual(
    phone.calls.map((call) => call.before),
    [null, null, entry(0).startedAt],
  );
  const { data, busyMore } = phone.store.getState();
  assert.equal(busyMore, false);
  assert.deepEqual(
    data.entries.map((item) => item.startedAt),
    [entry(1), entry(0), entry(-1)].map((item) => item.startedAt),
  );
});

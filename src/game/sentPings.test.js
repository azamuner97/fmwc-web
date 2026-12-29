import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gameTranslator } from './gameText.js';
import { formatClock, formatDayClock, timetableView } from './gameView.js';
import {
  appendSentPage,
  comingPings,
  hasOlderRunning,
  readSentPage,
  readSentPositions,
  refreshSentPages,
  sentAgeText,
  sentAudienceText,
  sentEntryTimeText,
  sentKindText,
  sentMarkers,
  sentPageUrl,
  sentPingLabel,
  sentPositionsUrl,
  sentRows,
  withPing,
} from './sentPings.js';

const locale = (name) =>
  JSON.parse(readFileSync(new URL(`../resources/l10n/${name}.json`, import.meta.url), 'utf8'));
const en = locale('en');
const de = locale('de');
const groups = { hunter: 'Tschugger', player: 'Anarchist:in' };
const t = gameTranslator((key) => en[key] ?? key, groups);
const tDe = gameTranslator((key) => de[key] ?? key, groups);

const NOW = new Date(2026, 11, 29, 14, 0).getTime();
const iso = (minutes) => new Date(NOW + minutes * 60000).toISOString();
const clock = (minutes) => formatClock(iso(minutes));
const ANNA = { gameSessionId: 3, memberId: 12 };

const place = (minutes, changes = {}) => ({
  audiences: ['hunters'],
  sentAt: iso(minutes),
  fixTime: iso(minutes),
  latitude: 47.1,
  longitude: 8.5,
  ...changes,
});
const single = (minutes, changes = {}) => ({
  kind: 'silenthunt',
  live: false,
  startedAt: iso(minutes),
  places: [place(minutes)],
  ...changes,
});
const answer = (entries, changes = {}) => ({
  ...ANNA,
  serverTime: iso(0),
  latest: [],
  entries,
  more: false,
  ...changes,
});
const page = (entries, more = false) => readSentPage(answer(entries, { more }), ANNA);
const starts = (data) => data.entries.map((entry) => (Date.parse(entry.startedAt) - NOW) / 60000);

test('an answer is checked and belongs to the member', () => {
  assert.equal(readSentPage(answer([], { memberId: 13 }), ANNA), null);
  assert.equal(readSentPage(answer([], { gameSessionId: 4 }), ANNA), null);
  assert.equal(readSentPage(answer(null), ANNA), null);
  assert.equal(readSentPage(answer([], { latest: undefined }), ANNA), null);
  assert.equal(readSentPage(null, ANNA), null);
  assert.equal(readSentPage(answer([]), null), null);
  assert.deepEqual(page([]), { latest: [], entries: [], cursor: null });
});

test('only the five known kinds and complete places are taken over', () => {
  const data = readSentPage(
    answer(
      [
        single(-1),
        single(-2, { kind: 'speedhunt' }),
        single(-3, { kind: 'somethingNew' }),
        single(-4, { places: [] }),
        single(-5, { places: [place(-5, { latitude: 91 })] }),
        single(-6, { places: [place(-6, { audiences: ['spectators'] })] }),
        single(-7, { places: [place(-7, { audiences: ['supporters', 'x', 'hunters'] })] }),
        null,
      ],
      {
        more: true,
        latest: [
          { kind: 'manual', ...place(-1) },
          { kind: 'speedhunt', ...place(0) },
        ],
      },
    ),
    ANNA,
  );
  assert.deepEqual(starts(data), [-1, -7]);
  assert.deepEqual(data.entries[1].places[0].audiences, ['hunters', 'supporters']);
  assert.deepEqual(
    data.latest.map((ping) => ping.kind),
    ['manual'],
  );
  assert.equal(data.cursor, iso(-7));
  assert.deepEqual(
    readSentPositions({
      positions: [
        { kind: 'live', ...place(0) },
        { kind: 'speedhunt', ...place(1) },
      ],
    }).map((ping) => ping.kind),
    ['live'],
  );
  assert.equal(readSentPositions({}), null);
});

test('addresses', () => {
  assert.equal(sentPageUrl(), '/api/game-status/sent?limit=50');
  assert.equal(
    sentPageUrl('2026-12-29T13:00:00.123456Z'),
    '/api/game-status/sent?limit=50&before=2026-12-29T13%3A00%3A00.123456Z',
  );
  assert.equal(sentPositionsUrl('a', 'b'), '/api/game-status/sent/positions?from=a&to=b');
});

test('pages follow each other and a refresh keeps the older ones', () => {
  const first = page([single(-1), single(-2)], true);
  const all = appendSentPage(first, page([single(-3), single(-4)], true));
  assert.deepEqual(starts(all), [-1, -2, -3, -4]);
  assert.equal(all.cursor, iso(-4));

  const fresh = refreshSentPages(all, page([single(0), single(-1)], true));
  assert.deepEqual(starts(fresh), [0, -1, -2, -3, -4]);
  assert.equal(fresh.cursor, iso(-4));
  // Everything that was loaded is on the new page.
  assert.equal(
    refreshSentPages(first, page([single(0), single(-1), single(-2)], true)).cursor,
    iso(-2),
  );
});

test('a refresh drops what was known after a reset and across a gap', () => {
  const known = page([single(-10), single(-11)], true);
  assert.deepEqual(starts(refreshSentPages(known, page([]))), []);
  assert.deepEqual(starts(refreshSentPages(known, page([single(0)]))), [0]);
  const gap = refreshSentPages(known, page([single(0), single(-1)], true));
  assert.deepEqual(starts(gap), [0, -1]);
  assert.equal(gap.cursor, iso(-1));
  assert.deepEqual(starts(refreshSentPages(null, page([single(0)]))), [0]);
});

test('an older live ping that was still running is read again', () => {
  const live = single(-60, { kind: 'live', live: true });
  const newest = page([single(0), single(-1)], true);
  assert.ok(hasOlderRunning(page([single(-1), live]), newest));
  assert.ok(!hasOlderRunning(page([single(-1), { ...live, endedAt: iso(-50) }]), newest));
  assert.ok(!hasOlderRunning(page([single(-1), live]), page([single(0)])));
  assert.ok(!hasOlderRunning(null, newest));
});

test('every kind, group and time in both languages', () => {
  const kinds = ['silenthunt', 'manual', 'live', 'outside', 'penalty'];
  assert.deepEqual(
    kinds.map((kind) => sentKindText(t, kind)),
    ['Silenthunt', 'Manual', 'Live', 'Outside', 'Penalty'],
  );
  assert.deepEqual(
    kinds.map((kind) => sentKindText(tDe, kind)),
    ['Silenthunt', 'Manuell', 'Live', 'Ausserhalb', 'Strafe'],
  );
  assert.equal(
    sentAudienceText(tDe, ['hunters', 'players', 'supporters']),
    'Tschugger, Anarchist:in, Unterstützer',
  );

  const [entry] = page([single(-20)]).entries;
  assert.equal(sentEntryTimeText(t, entry, NOW), clock(-20));
  const [live] = page([single(-20, { kind: 'live', live: true })]).entries;
  assert.equal(sentEntryTimeText(tDe, live, NOW), `seit ${clock(-20)}`);
  assert.equal(
    sentEntryTimeText(t, { ...live, endedAt: iso(-5) }, NOW),
    `${clock(-20)}–${clock(-5)}`,
  );
  assert.equal(sentEntryTimeText(t, { ...live, endedAt: iso(-20) }, NOW), clock(-20));
  assert.notEqual(formatDayClock(iso(-1440), NOW), clock(-1440), 'yesterday names its date');
});

test('the age of a location only when it was clearly old and real', () => {
  assert.equal(sentAgeText(t, place(0, { fixTime: iso(-1) })), '');
  assert.equal(sentAgeText(tDe, place(0, { fixTime: iso(-12.5) })), 'Standort war 12 Min. alt');
  assert.equal(sentAgeText(t, place(0, { fixTime: iso(-190) })), 'Location was 3 h old');
  assert.equal(sentAgeText(t, place(0, { fixTime: iso(-12), fake: true })), '');
  assert.equal(sentAgeText(t, place(0, { fixTime: null })), '');
});

test('split places stay apart, one place is one marker', () => {
  const fake = place(-1, { latitude: 47.2, fake: true });
  const [entry] = page([
    single(-1, { places: [fake, place(-1, { audiences: ['players'] })] }),
  ]).entries;
  assert.deepEqual(
    entry.places.map((item) => [item.audiences.join(), item.fake, item.latitude]),
    [
      ['hunters', true, 47.2],
      ['players', false, 47.1],
    ],
  );
  const markers = sentMarkers(
    readSentPositions({
      positions: [
        { kind: 'silenthunt', ...fake },
        { kind: 'silenthunt', ...place(-1, { audiences: ['players'] }) },
        { kind: 'manual', ...place(-3, { audiences: ['supporters'] }) },
      ],
    }),
  );
  assert.deepEqual(
    markers.map((marker) => [marker.audiences.join(), marker.pings.length]),
    [
      ['hunters', 1],
      ['players,supporters', 2],
    ],
  );
});

test('a ping of the history joins the last ones once', () => {
  const latest = [{ kind: 'manual', ...place(-1) }];
  assert.equal(withPing(latest, null), latest);
  assert.equal(withPing(latest, { kind: 'manual', ...place(-1) }), latest);
  assert.equal(withPing(latest, { kind: 'manual', ...place(-9) }).length, 2);
});

const timetable = (states) =>
  timetableView(
    states.map(([minutes, state], index) => ({
      entryId: index + 1,
      memberId: 12,
      scheduledAt: iso(minutes),
      state,
    })),
    { offsetMs: 0, now: NOW, running: true, timetableRunning: true },
  );

test('timetable pings that were not sent join by time, sent ones come only from the log', () => {
  const pings = timetable([
    [-30, 'sent'],
    [-20, 'skipped'],
    [-10, 'failed'],
    [-1, 'scheduled'],
    [10, 'scheduled'],
  ]);
  const rows = sentRows(page([single(-15, { kind: 'manual' }), single(-30)]), pings);
  assert.deepEqual(
    rows.map((row) => [(row.time - NOW) / 60000, row.entry?.kind ?? row.ping.state]),
    [
      [-10, 'failed'],
      [-15, 'manual'],
      [-20, 'skipped'],
      [-30, 'silenthunt'],
    ],
  );
  assert.equal(new Set(rows.map((row) => row.key)).size, rows.length);
  // The coming card keeps the rest, and no ping is in both.
  assert.deepEqual(
    comingPings(pings).map((ping) => ping.state),
    ['due', 'scheduled'],
  );
  // Rows from before the loaded entries wait for their page.
  assert.deepEqual(
    sentRows(page([single(-15)], true), pings).map((row) => (row.time - NOW) / 60000),
    [-10, -15],
  );
});

test('a ping inside a break is coming before its time and a row after it', () => {
  const view = (now) =>
    timetableView([{ entryId: 1, memberId: 12, scheduledAt: iso(0), state: 'scheduled' }], {
      participants: [
        {
          memberId: 12,
          caught: false,
          break: { state: 'active', startedAt: iso(-10), endsAt: iso(10) },
        },
      ],
      offsetMs: 0,
      now,
      running: true,
      timetableRunning: true,
    });
  const nothing = page([]);
  assert.equal(comingPings(view(NOW - 60000)).length, 1);
  assert.equal(sentRows(nothing, view(NOW - 60000)).length, 0);
  assert.equal(comingPings(view(NOW + 60000)).length, 0);
  assert.equal(sentRows(nothing, view(NOW + 60000))[0].ping.state, 'protected');
});

test('the texts exist in English and German with the same placeholders', () => {
  const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
  const keys = Object.keys(en).filter((key) => /^gameSent|^gamePingsComing/.test(key));
  assert.ok(keys.length > 15);
  for (const key of keys) {
    assert.ok(de[key], key);
    assert.deepEqual(placeholders(de[key]), placeholders(en[key]), key);
    assert.doesNotMatch(de[key], /ß/, key);
  }
  assert.equal(
    de.gameSentInfo,
    'Alle deine Pings, die andere Gruppen erhalten haben. Speedhunt-Pings erscheinen hier nie.',
  );
});

test('the card of a ping names the groups, the time, another day and a fake', () => {
  assert.equal(sentPingLabel(t, place(-1), NOW), `Tschugger ${clock(-1)}`);
  assert.equal(
    sentPingLabel(tDe, place(-1, { fake: true, audiences: ['hunters', 'players'] }), NOW),
    `Tschugger, Anarchist:in ${clock(-1)} · Fake`,
  );
  const yesterday = sentPingLabel(t, place(-1440), NOW);
  assert.equal(yesterday, `Tschugger ${formatDayClock(iso(-1440), NOW)}`);
  assert.notEqual(yesterday, `Tschugger ${clock(-1440)}`);
  assert.equal(formatDayClock(null, NOW), '');
});

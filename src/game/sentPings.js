// A player's or supporter's own pings that other groups received (/api/game-status/sent and .../sent/positions).
// The server decides what belongs here; pings of any other kind are never shown, and nothing here counts or numbers
// the pings, claims to be complete or refers to anything that could be missing.

import { groupPlural } from './gameText.js';
import {
  formatClock,
  formatDate,
  formatDayClock,
  positiveId,
  validCoordinate,
} from './gameView.js';

export const SENT_URL = '/api/game-status/sent';
export const SENT_PAGE_SIZE = 50;

const kindTexts = new Map([
  ['silenthunt', 'gameSentKindSilenthunt'],
  ['manual', 'gameSentKindManual'],
  ['live', 'gameSentKindLive'],
  ['outside', 'gameSentKindOutside'],
  ['penalty', 'gameSentKindPenalty'],
]);

// The receiving groups, in the order they are named, with their role.
const audienceRoles = new Map([
  ['hunters', 'hunter'],
  ['players', 'player'],
  ['supporters', 'supporter'],
]);

// A location this much older than its ping is worth saying.
const OLD_LOCATION_MS = 2 * 60000;
const HOUR_MS = 3600000;

const timeOf = (value) => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
};

const sentPlace = (value) => {
  const audiences = [...audienceRoles.keys()].filter(
    (audience) => Array.isArray(value?.audiences) && value.audiences.includes(audience),
  );
  if (
    !audiences.length ||
    timeOf(value.sentAt) === null ||
    !validCoordinate(value.latitude, value.longitude)
  ) {
    return null;
  }
  return {
    audiences,
    sentAt: value.sentAt,
    fixTime: timeOf(value.fixTime) === null ? null : value.fixTime,
    latitude: value.latitude,
    longitude: value.longitude,
    fake: value.fake === true,
  };
};

const sentPing = (value) => {
  const place = kindTexts.has(value?.kind) ? sentPlace(value) : null;
  return place && { kind: value.kind, ...place };
};

const sentEntry = (value) => {
  if (!kindTexts.has(value?.kind) || timeOf(value.startedAt) === null) return null;
  const places = (Array.isArray(value.places) ? value.places : []).map(sentPlace).filter(Boolean);
  if (!places.length) return null;
  const live = value.live === true;
  return {
    kind: value.kind,
    live,
    startedAt: value.startedAt,
    endedAt: live && timeOf(value.endedAt) !== null ? value.endedAt : null,
    places,
  };
};

const newestFirst = (a, b) => timeOf(b.startedAt) - timeOf(a.startedAt);

/**
 * A checked answer of /api/game-status/sent for this member, or null for one that is not usable or belongs to another
 * member. `cursor` is where the next page starts, null without one.
 */
export const readSentPage = (value, member) => {
  if (
    !positiveId(member?.memberId) ||
    value?.gameSessionId !== member.gameSessionId ||
    value.memberId !== member.memberId ||
    !Array.isArray(value.latest) ||
    !Array.isArray(value.entries)
  ) {
    return null;
  }
  // As the server wrote it, which may be more exact than a time here.
  const oldest = value.entries
    .map((entry) => entry?.startedAt)
    .filter((startedAt) => timeOf(startedAt) !== null)
    .reduce((a, b) => (a !== null && timeOf(a) <= timeOf(b) ? a : b), null);
  return {
    latest: value.latest.map(sentPing).filter(Boolean),
    entries: value.entries.map(sentEntry).filter(Boolean).sort(newestFirst),
    cursor: value.more === true ? oldest : null,
  };
};

/** The checked pings of /api/game-status/sent/positions, or null for an unusable answer. */
export const readSentPositions = (value) =>
  Array.isArray(value?.positions) ? value.positions.map(sentPing).filter(Boolean) : null;

export const sentPageUrl = (before = null) => {
  const query = new URLSearchParams({ limit: SENT_PAGE_SIZE });
  if (before) query.set('before', before);
  return `${SENT_URL}?${query}`;
};

export const sentPositionsUrl = (from, to) =>
  `${SENT_URL}/positions?${new URLSearchParams({ from, to })}`;

/** What is known, with the page that follows it. */
export const appendSentPage = (known, page) => ({
  latest: known.latest,
  entries: [...known.entries, ...page.entries],
  cursor: page.cursor,
});

/**
 * The newest page over what was known: it replaces everything from its last entry on, and older entries that were
 * loaded before stay. They do not when the page is everything there is (the game was reset), or when it does not reach
 * them, because there would be a gap.
 */
export const refreshSentPages = (known, page) => {
  const reaches = (entry) => timeOf(entry.startedAt) >= timeOf(page.cursor);
  if (!known || page.cursor === null || !known.entries.some(reaches)) return page;
  const older = known.entries.filter((entry) => !reaches(entry));
  return older.length
    ? { latest: page.latest, entries: [...page.entries, ...older], cursor: known.cursor }
    : page;
};

const running = (entry) => entry.live && entry.endedAt === null;

/** Whether a live ping from before `page` was still running when it was read, so its end may be known by now. */
export const hasOlderRunning = (known, page) =>
  page.cursor !== null &&
  Boolean(
    known?.entries.some((item) => running(item) && timeOf(item.startedAt) < timeOf(page.cursor)),
  );

export const sentKindText = (t, kind) => t(kindTexts.get(kind));

/** The receiving groups by name: "Tschugger, Anarchist:in". */
export const sentAudienceText = (t, audiences) =>
  audiences.map((audience) => groupPlural(t, audienceRoles.get(audience))).join(', ');

/** The line of a ping on its card: "Tschugger 14:05", and that it was a fake. */
export const sentPingLabel = (t, ping, now = Date.now()) =>
  `${sentAudienceText(t, ping.audiences)} ${formatDayClock(ping.sentAt, now)}${
    ping.fake ? ` · ${t('gameSentFake')}` : ''
  }`;

/** When an entry was sent: one time, a live ping from start to end, or since when it runs. */
export const sentEntryTimeText = (t, entry, now = Date.now()) => {
  const start = formatDayClock(entry.startedAt, now);
  if (!entry.live) return start;
  if (running(entry)) return t('gameSentSince', { time: start });
  const end =
    formatDate(entry.startedAt) === formatDate(entry.endedAt)
      ? formatClock(entry.endedAt)
      : formatDayClock(entry.endedAt, now);
  return end === start ? start : `${start}–${end}`;
};

/** How old the location was when it was sent; empty for a current one and for a fake, which has no real age. */
export const sentAgeText = (t, place) => {
  const fixTime = timeOf(place.fixTime);
  const age = fixTime === null || place.fake ? 0 : timeOf(place.sentAt) - fixTime;
  if (age < OLD_LOCATION_MS) return '';
  return age < 2 * HOUR_MS
    ? t('gameSentAgeMinutes', { minutes: Math.floor(age / 60000) })
    : t('gameSentAgeHours', { hours: Math.floor(age / HOUR_MS) });
};

/**
 * Pings by place, for the map: `[{ latitude, longitude, audiences, pings }]`. Pings to several groups at one place are
 * one marker.
 */
export const sentMarkers = (pings) => {
  const markers = new Map();
  for (const ping of pings) {
    const key = `${ping.latitude},${ping.longitude}`;
    const marker = markers.get(key) ?? {
      latitude: ping.latitude,
      longitude: ping.longitude,
      audiences: [],
      pings: [],
    };
    marker.audiences.push(...ping.audiences);
    marker.pings.push(ping);
    markers.set(key, marker);
  }
  return [...markers.values()];
};

/** The pings with one more, unless it is among them. */
export const withPing = (pings, ping) =>
  !ping ||
  pings.some((item) =>
    ['kind', 'sentAt', 'latitude', 'longitude'].every((name) => item[name] === ping[name]),
  )
    ? pings
    : [...pings, ping];

// A timetable ping that is over without having been sent.
const NOT_SENT_STATES = new Set(['skipped', 'failed', 'protected']);

/** The timetable pings that are still to come, with those whose time has passed but that are still open. */
export const comingPings = (pings) =>
  pings.filter(
    (ping) => ping.upcoming || !(ping.state === 'sent' || NOT_SENT_STATES.has(ping.state)),
  );

/**
 * The rows of the own history, newest first: what other groups received, and between it the timetable pings
 * (timetableView) that were not sent. A sent timetable ping comes only from the log, so nothing appears twice. Pings
 * from before the loaded entries wait for their page.
 */
export const sentRows = (data, pings = []) => {
  const seen = new Map();
  const sent = data.entries.map((entry) => {
    const id = `${entry.kind}:${entry.startedAt}`;
    const same = seen.get(id) ?? 0;
    seen.set(id, same + 1);
    return { key: `sent:${id}:${same}`, time: timeOf(entry.startedAt), entry };
  });
  const notSent = pings
    .filter((ping) => !ping.upcoming && NOT_SENT_STATES.has(ping.state))
    .map((ping) => ({ key: `ping:${ping.entryId}`, time: timeOf(ping.scheduledAt), ping }))
    .filter((row) => data.cursor === null || row.time >= timeOf(data.cursor));
  return [...sent, ...notSent].sort((a, b) => b.time - a.time);
};

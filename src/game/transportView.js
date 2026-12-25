// The Game page's view of /api/game-transport: rides (public transport, taxi, hitchhiking) and visits to buildings
// with their limits. The server counts and decides; this module only lets its values tick on this device between
// two answers, previews what a new entry or another number of stations would make, and words amounts and refusals.
// Amounts in minutes are seconds here and on the wire, and become whole minutes only in amountView.

import { formatClock, gameMemberKey, positiveId, serverNow } from './gameView.js';

export const TRANSPORT_TYPES = ['publicTransport', 'taxi', 'hitchhiking', 'building'];
/** Only public transport has stations. */
export const countsStations = (type) => type === 'publicTransport';
/** The open entry's row turns orange this long before its time is up. */
export const TIME_WARNING_SECONDS = 120;
/** How the start of an entry can be chosen; the numbers are minutes ago. */
export const ENTER_TIMES = ['now', 5, 10, 'other'];
export const MAX_STATIONS = 999;

const UNITS = new Set(['unlimited', 'rides', 'stations', 'minutes']);
const TRANSPORT_URL = '/api/game-transport';
// The server sets a time up to this far ahead to now and refuses anything later.
const FUTURE_TOLERANCE_MS = 60 * 1000;
// A time of day that lies ahead means yesterday's only shortly after midnight; otherwise it is a slip.
const YESTERDAY_LIMIT_MS = 12 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;

const list = (value) => (Array.isArray(value) ? value : []);
const timeOf = (value) => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
};
const amountOf = (value) => (Number.isFinite(value) && value >= 0 ? value : null);
const stationsOf = (value) =>
  Number.isSafeInteger(value) && value >= 0 && value <= MAX_STATIONS ? value : null;

/** Hunters have no access to entries and never ask for them. */
export const readsTransport = (role) =>
  role === 'player' || role === 'supporter' || role === 'spectator';

/** Light validation of an answer of /api/game-transport before it reaches the store. */
export const validGameTransport = (value) =>
  Boolean(
    value &&
    typeof value === 'object' &&
    positiveId(value.gameSessionId) &&
    positiveId(value.memberId) &&
    timeOf(value.serverTime) !== null &&
    typeof value.running === 'boolean' &&
    Array.isArray(value.types) &&
    Array.isArray(value.members),
  );

/**
 * The newer of the stored and an arriving answer: reads and writes run side by side, so a read that started
 * before a tap must not undo what the tap's own answer already shows.
 */
export const newerTransport = (stored, arriving) =>
  stored &&
  arriving &&
  gameMemberKey(stored) === gameMemberKey(arriving) &&
  timeOf(stored.serverTime) > timeOf(arriving.serverTime)
    ? stored
    : arriving;

// Amounts ------------------------------------------------------------------------------------------------

/**
 * An amount as it is written: whole numbers, minutes rounded down. Above the limit they are rounded up and at
 * least one more than allowed, so nobody who is over reads "30 of 30 min".
 */
export const amountView = ({ unit, used, allowed, exceeded = false }) => {
  if (unit !== 'minutes') return { unit, used, allowed };
  const allowedMinutes = allowed === null ? null : Math.floor(allowed / 60);
  return {
    unit,
    used:
      exceeded && allowedMinutes !== null
        ? Math.max(Math.ceil(used / 60), allowedMinutes + 1)
        : Math.floor(used / 60),
    allowed: allowedMinutes,
  };
};

// Per unit: without a limit (one, many) and with one (allowed 1, many).
const amountKeys = {
  rides: [
    'gameTransportRidesOne',
    'gameTransportRides',
    'gameTransportRidesOfOne',
    'gameTransportRidesOf',
  ],
  stations: [
    'gameTransportStationsOne',
    'gameTransportStationsMany',
    'gameTransportStationsOfOne',
    'gameTransportStationsOf',
  ],
  minutes: [
    'gameTransportMinutes',
    'gameTransportMinutes',
    'gameTransportMinutesOf',
    'gameTransportMinutesOf',
  ],
};

/** "7 of 9 stations", "3 of 2 rides", "12 of 30 min", without a limit "3 rides". */
export const amountText = (t, { unit, used, allowed }) => {
  const [one, many, ofOne, ofMany] = amountKeys[unit];
  if (allowed === null) return t(used === 1 ? one : many, { used });
  return t(allowed === 1 ? ofOne : ofMany, { used, allowed });
};

const typeKeys = {
  publicTransport: 'gameTransportPublicTransport',
  taxi: 'gameTransportTaxi',
  hitchhiking: 'gameTransportHitchhiking',
  building: 'gameTransportBuilding',
};

/** The text key of an entry type's name, or null for an unknown one. */
export const transportTypeKey = (type) => typeKeys[type] ?? null;

/** "Public transport 14:02–14:20", or "Public transport since 15:10" while it is open. */
export const entryLabel = (t, entry) =>
  entry.leftAt
    ? t('gameTransportEntryRange', {
        type: t(typeKeys[entry.type]),
        from: formatClock(entry.enteredAt),
        to: formatClock(entry.leftAt),
      })
    : t('gameTransportEntrySince', {
        type: t(typeKeys[entry.type]),
        time: formatClock(entry.enteredAt),
      });

// State --------------------------------------------------------------------------------------------------

const validEntry = (entry) =>
  Boolean(
    entry &&
    positiveId(entry.id) &&
    TRANSPORT_TYPES.includes(entry.type) &&
    timeOf(entry.enteredAt) !== null &&
    (entry.leftAt == null || timeOf(entry.leftAt) !== null),
  );

/** A type's use at `tick` seconds after the answer, with the unit it is shown in. */
const totalView = (type, unit, total, open, tick) => {
  const running = open?.type === type ? tick : 0;
  const allowed = unit === 'unlimited' ? null : amountOf(total?.allowed);
  // Without a limit a building shows its time and everything else its rides.
  let shown = unit;
  if (unit === 'unlimited') shown = type === 'building' ? 'minutes' : 'rides';
  const counted = {
    rides: total?.rides,
    stations: total?.stations,
    minutes: total?.countedSeconds,
  }[shown];
  let used = (unit === 'unlimited' ? null : amountOf(total?.used)) ?? amountOf(counted) ?? 0;
  if (shown === 'minutes') used += running;
  // While someone is inside, their time is up as soon as nothing is left.
  const exceeded =
    allowed !== null &&
    (shown === 'minutes' && open?.type === type ? used >= allowed : used > allowed);
  return {
    unit: shown,
    used,
    allowed,
    exceeded,
    visitLimit: unit === 'minutes' ? amountOf(total?.visitLimit) : null,
    amount: amountView({ unit: shown, used, allowed, exceeded }),
  };
};

const memberView = (transport, member, offsetMs, now) => {
  const current = serverNow(offsetMs, now);
  // Time counts only while the game runs.
  const tick = transport.running
    ? Math.max(0, Math.floor((current - timeOf(transport.serverTime)) / 1000))
    : 0;
  const raw = list(member.entries).filter(validEntry);
  const openEntry = raw.find((entry) => entry.leftAt == null) ?? null;
  const active = new Map(
    transport.types
      .filter((item) => TRANSPORT_TYPES.includes(item?.type) && UNITS.has(item.unit))
      .map((item) => [item.type, item]),
  );
  const totals = new Map(
    TRANSPORT_TYPES.map((type) => [
      type,
      totalView(
        type,
        active.get(type)?.unit ?? 'unlimited',
        list(member.totals).find((item) => item?.type === type),
        openEntry,
        tick,
      ),
    ]),
  );
  const missing = (entry) =>
    active.get(entry.type)?.unit === 'stations' && stationsOf(entry.stations) === null;
  const entries = raw
    .map((entry) => {
      const open = entry.leftAt == null;
      const overFrom = timeOf(entry.overFrom);
      return {
        id: entry.id,
        type: entry.type,
        enteredAt: entry.enteredAt,
        leftAt: entry.leftAt ?? null,
        open,
        stations: countsStations(entry.type) ? stationsOf(entry.stations) : null,
        stationsMissing: missing(entry),
        countedSeconds: (amountOf(entry.countedSeconds) ?? 0) + (open ? tick : 0),
        over: overFrom !== null && overFrom <= current,
        addedByOperator: entry.createdBy === 'operator',
        // Only a change by someone else says anything to the member.
        changedBy:
          typeof entry.changedBy === 'string' &&
          entry.changedBy.trim() &&
          entry.changedBy !== member.name
            ? entry.changedBy
            : null,
      };
    })
    .sort((a, b) => timeOf(b.enteredAt) - timeOf(a.enteredAt) || b.id - a.id);

  let open = entries.find((entry) => entry.open) ?? null;
  if (open) {
    const total = totals.get(open.type);
    const limitAt = timeOf(openEntry.timeLimitAt);
    let leftSeconds = null;
    if (total.unit === 'minutes') {
      const left = [
        total.visitLimit === null ? null : total.visitLimit - open.countedSeconds,
        total.allowed === null ? null : total.allowed - total.used,
      ].filter((value) => value !== null);
      if (transport.running && limitAt !== null) leftSeconds = (limitAt - current) / 1000;
      else if (left.length) leftSeconds = Math.min(...left);
    }
    const timeUp = leftSeconds !== null && leftSeconds <= 0;
    open = {
      ...open,
      active: active.has(open.type),
      total,
      leftSeconds: leftSeconds === null ? null : Math.max(0, leftSeconds),
      // The limit's time only stands while the time counts.
      limitAt:
        transport.running && limitAt !== null && total.unit === 'minutes'
          ? openEntry.timeLimitAt
          : null,
      paused: !transport.running && leftSeconds !== null,
      timeUp,
      over: open.over || total.exceeded || timeUp,
    };
  }
  // The clock can pass the limit between two answers.
  const shownEntries = entries.map((entry) =>
    entry.id === open?.id ? { ...entry, over: open.over } : entry,
  );
  return {
    memberId: member.memberId,
    name: typeof member.name === 'string' && member.name ? member.name : `#${member.memberId}`,
    role: member.role,
    number: positiveId(member.number),
    current,
    running: transport.running,
    types: TRANSPORT_TYPES.filter((type) => active.has(type)).map((type) => ({
      type,
      onExceeded: active.get(type).onExceeded === 'automatic' ? 'automatic' : 'operator',
      total: totals.get(type),
    })),
    entries: shownEntries,
    open,
  };
};

/**
 * The signed-in participant's rides and visits at `now`: the active types with their use and limit, the open entry
 * and all entries, newest first. Null when there is nothing to show: no active type and no entry, or no data.
 */
export const transportView = (transport, offsetMs, now = Date.now()) => {
  const member = list(transport?.members).find((item) => item?.memberId === transport.memberId);
  if (!member) return null;
  const view = memberView(transport, member, offsetMs, now);
  return view.types.length || view.entries.length ? view : null;
};

/** The same for every participant, for spectators; null when there is nothing to show at all. */
export const transportMembersView = (transport, offsetMs, now = Date.now()) => {
  const members = list(transport?.members)
    .filter((item) => positiveId(item?.memberId))
    .map((item) => memberView(transport, item, offsetMs, now));
  return members.some((item) => item.types.length || item.entries.length) ? members : null;
};

/** Why nothing can be entered now, or null. Leaving always works. */
export const enterBlockedReason = ({ running, caught }) => {
  if (caught) return 'caught';
  return running ? null : 'stopped';
};

// Input --------------------------------------------------------------------------------------------------

/** What a stations field may hold: up to three digits. */
export const stationsInput = (text) => String(text).replace(/\D/g, '').slice(0, 3);

/** The number of stations in a field, or null when it is empty (missing). */
export const parseStations = (text) => (stationsInput(text) ? Number(stationsInput(text)) : null);

const timeOfDay = (time, current) => {
  const match = /^(\d{2}):(\d{2})/.exec(time ?? '');
  if (!match) return null;
  const date = new Date(current);
  date.setHours(Number(match[1]), Number(match[2]), 0, 0);
  if (date.getTime() <= current + FUTURE_TOLERANCE_MS) return date.getTime();
  const today = date.getTime();
  date.setDate(date.getDate() - 1);
  return current - date.getTime() <= YESTERDAY_LIMIT_MS ? date.getTime() : today;
};

/**
 * When a new entry starts, in server time: `{ at, problem }`. `when` is one of ENTER_TIMES and `time` the chosen
 * time of day ("14:05"). The problem (a refusal code, with the entry in the way) only covers what this device
 * knows; the server checks everything again.
 */
export const enterTime = (view, { when, time }) => {
  const { current, open, entries } = view;
  if (when === 'now') return { at: current, problem: null };
  let at = when === 'other' ? timeOfDay(time, current) : current - when * MINUTE_MS;
  if (at === null) return { at: null, problem: { code: 'noTime' } };
  if (at > current + FUTURE_TOLERANCE_MS) return { at, problem: { code: 'future' } };
  if (when === 'other') {
    // A time of day has no seconds: the minute in which the last entry ended is not an overlap.
    const ended = entries
      .map((entry) => timeOf(entry.leftAt))
      .filter((leftAt) => leftAt !== null && leftAt > at && leftAt < at + MINUTE_MS);
    if (ended.length) at = Math.max(...ended);
  }
  const overlap = entries.find((entry) =>
    entry.id === open?.id ? at <= timeOf(entry.enteredAt) : at < timeOf(entry.leftAt),
  );
  return { at, problem: overlap ? { code: 'overlap', entry: overlap } : null };
};

// Previews -----------------------------------------------------------------------------------------------

const consequenceOf = (onExceeded) => (onExceeded === 'automatic' ? 'live' : 'operator');

/**
 * What entering `type` at `at` would make: `{ amount, leftSeconds, exceeded, consequence }`. `exceeded` is null,
 * `limit` (rides or stations), `game` or `visit` (time used up); `consequence` is `live` (a live ping starts at
 * once), `continues` (the one of the open entry goes on) or `operator` (they decide). An open entry ends at the same
 * moment, with `leaveStations` (null: its stored number stays, as in `enterRequest`). `live` are the person's own
 * live pings (`status.live`). Null without anything to say.
 */
export const enterPreview = (
  view,
  { type, stations = null, leaveStations = null, at, live = [] },
) => {
  const item = view.types.find((entry) => entry.type === type);
  if (!item || at === null) return null;
  const { unit, used, allowed, visitLimit } = item.total;
  // With `Change line` the open entry has the same type, and its live ping moves on to the new ride.
  const same = view.open?.type === type ? view.open : null;
  const running =
    same !== null &&
    list(live).some(
      (item) => item?.source === 'penalty' && item.penaltyType === type && item.endsAt == null,
    );
  const result = (values) => {
    const consequence = values.exceeded ? consequenceOf(item.onExceeded) : null;
    return {
      amount: null,
      leftSeconds: null,
      ...values,
      consequence: consequence === 'live' && running ? 'continues' : consequence,
    };
  };
  if (unit === 'minutes') {
    const back = Math.max(0, (view.current - at) / 1000);
    // Changing lines only moves time from one entry to the next.
    const gameLeft = allowed === null ? null : allowed - used - (same ? 0 : back);
    const visitLeft = visitLimit === null ? null : visitLimit - back;
    const left = [gameLeft, visitLeft].filter((value) => value !== null);
    if (!left.length) return null;
    let exceeded = null;
    if (gameLeft !== null && gameLeft <= 0) exceeded = 'game';
    else if (visitLeft !== null && visitLeft <= 0) exceeded = 'visit';
    return result({ leftSeconds: Math.max(0, Math.min(...left)), exceeded });
  }
  const stored = same?.stations ?? 0;
  const after =
    unit === 'rides'
      ? used + 1
      : used + (stations ?? 0) + (same ? (leaveStations ?? stored) - stored : 0);
  const exceeded = allowed !== null && after > allowed;
  return result({
    amount: amountView({ unit, used: after, allowed }),
    exceeded: exceeded ? 'limit' : null,
  });
};

/**
 * What another number of stations would make of an entry, while it stays open or (`leaving`, and for a finished
 * one) afterwards, when only the operator decides. Without a number (null) saving clears the stored one, and leaving
 * keeps it. No consequence when nothing is added, or when the open entry is above the limit already. Null when
 * stations are not what is limited.
 */
export const stationsPreview = (view, entry, stations, { leaving = false } = {}) => {
  const item = view.types.find((candidate) => candidate.type === entry.type);
  if (item?.total.unit !== 'stations') return null;
  const { used, allowed } = item.total;
  const stored = entry.stations ?? 0;
  const after = used - stored + (stations ?? (leaving ? stored : 0));
  const exceeded = allowed !== null && after > allowed;
  let consequence = null;
  if (exceeded && after > used) {
    if (!entry.open || leaving) consequence = 'operator';
    else if (!view.open?.over) consequence = consequenceOf(item.onExceeded);
  }
  return {
    amount: amountView({ unit: 'stations', used: after, allowed }),
    leftSeconds: null,
    exceeded: exceeded ? 'limit' : null,
    consequence,
  };
};

const consequenceKeys = {
  live: 'gameTransportStartsLivePing',
  continues: 'gameTransportLivePingGoesOn',
  operator: 'gameTransportOperatorDecides',
};

/** "17 min", or the seconds of the last minute. */
const leftText = (t, seconds) =>
  seconds >= 60
    ? t('gameDurationMinutes', { minutes: Math.floor(seconds / 60) })
    : t('gameDurationSeconds', { seconds: Math.floor(seconds) });

/** A preview as one line, e.g. "This makes 10 of 9 stations. A live ping to hunters starts at once." */
export const previewText = (t, preview) => {
  if (!preview) return '';
  const parts = [];
  if (preview.exceeded === 'game') parts.push(t('gameTransportTimeUsedUp'));
  else if (preview.exceeded === 'visit') parts.push(t('gameTransportVisitUsedUp'));
  else if (preview.leftSeconds !== null) {
    parts.push(t('gameTransportTimeLeft', { time: leftText(t, preview.leftSeconds) }));
  } else parts.push(t('gameTransportMakes', { amount: amountText(t, preview.amount) }));
  if (preview.consequence) parts.push(t(consequenceKeys[preview.consequence]));
  return parts.join(' ');
};

// Requests -----------------------------------------------------------------------------------------------

/** A new key for one tap: repeating the request with the same key never makes a second entry. */
export const newClientKey = () =>
  [...crypto.getRandomValues(new Uint8Array(16))]
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('');

// Stations are only sent when there is something to say: a missing number leaves the stored one alone.
const changedStations = (entry, stations) =>
  countsStations(entry.type) && stations !== null && stations !== entry.stations
    ? { stations }
    : {};

/**
 * Entering, and leaving the open entry (`leave`) at the same moment. "Now" names no time: the server uses its own.
 * Every request is `{ method, url, body }`.
 */
export const enterRequest = ({
  type,
  stations = null,
  when,
  at,
  clientKey,
  leave = null,
  leaveStations = null,
}) => ({
  method: 'POST',
  url: `${TRANSPORT_URL}/entries`,
  body: {
    type,
    ...(countsStations(type) && stations !== null ? { stations } : {}),
    ...(when === 'now' ? {} : { enteredAt: new Date(at).toISOString() }),
    clientKey,
    ...(leave ? { leave: { entryId: leave.id, ...changedStations(leave, leaveStations) } } : {}),
  },
});

export const leaveRequest = (entry, stations = null) => ({
  method: 'POST',
  url: `${TRANSPORT_URL}/entries/${entry.id}/leave`,
  body: changedStations(entry, stations),
});

export const stationsRequest = (entry, stations) => ({
  method: 'PUT',
  url: `${TRANSPORT_URL}/entries/${entry.id}/stations`,
  body: { stations },
});

// Refusals -----------------------------------------------------------------------------------------------

const refusalKeys = {
  notRunning: 'gameTransportErrorNotRunning',
  future: 'gameTransportErrorFuture',
  order: 'gameTransportErrorOrder',
  overlap: 'gameTransportErrorOverlap',
  openEntry: 'gameTransportErrorOpenEntry',
  inactive: 'gameTransportErrorInactive',
  caught: 'gameNowCaught',
  changed: 'gameTransportErrorChanged',
  gameStopped: 'gameTransportErrorGameStopped',
  noTime: 'gameTransportErrorNoTime',
};

/** Why the server refused a request, from the body fetchOrThrow keeps as the error's message; else null. */
export const refusalOf = (error) => {
  try {
    const body = JSON.parse(error?.message);
    const refusal = list(body?.errors).find((item) => typeof item?.code === 'string');
    if (!refusal) return null;
    const message = [refusal.message, body.message].find(
      (item) => typeof item === 'string' && item.trim(),
    );
    return {
      code: refusal.code,
      message: message ?? null,
      entry: validEntry(refusal.entry) ? refusal.entry : null,
    };
  } catch {
    return null;
  }
};

/** Whether the request got no answer at all (no connection, or it took too long): it may still have arrived. */
export const isConnectionError = (error) =>
  error?.name === 'TypeError' || error?.name === 'AbortError';

/** A refusal or time problem as text; a code without a text of its own shows the server's message. */
export const refusalText = (t, { code, message, entry }) =>
  refusalKeys[code]
    ? t(refusalKeys[code], { entry: entry ? ` (${entryLabel(t, entry)})` : '' })
    : message || t('gameTransportErrorFailed');

/** Why a request failed, as text for the member. */
export const transportErrorText = (t, error) => {
  if (isConnectionError(error)) return t('gameTransportErrorConnection');
  const refusal = refusalOf(error);
  return refusal ? refusalText(t, refusal) : t('gameTransportErrorFailed');
};

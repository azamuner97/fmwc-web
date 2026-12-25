// The Game page's view of /api/game-transport: rides (public transport, taxi, hitchhiking) and visits to buildings
// with their limits. The server counts and decides; this module only lets its values tick on this device between
// two answers, previews what a new entry or another number of stations would make, and words amounts and refusals.
// Amounts in minutes are seconds here and on the wire, and become whole minutes only in amountView.
// Taps that are not sent yet (transportQueue.js) are laid over the server's answer by projectTransport.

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
// A first attempt without an answer may be stored already, with the server's own time, shortly after the tap.
const LOST_ANSWER_EARLY_MS = 2 * 1000;
const LOST_ANSWER_LATE_MS = 30 * 1000;
// No first attempt takes longer; a mark further ahead comes from a clock that was set back.
const MAX_DIRECT_MS = MINUTE_MS;

const list = (value) => (Array.isArray(value) ? value : []);
/** An ISO time in milliseconds, or null. */
export const timeOf = (value) => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
};
const isoOf = (time) => new Date(time).toISOString();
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

// An entry that only this phone knows has the key of its tap instead of the server's ID.
const localEntry = (entry) => entry.queued === true && typeof entry.id === 'string';

const validEntry = (entry) =>
  Boolean(
    entry &&
    (positiveId(entry.id) || localEntry(entry)) &&
    TRANSPORT_TYPES.includes(entry.type) &&
    timeOf(entry.enteredAt) !== null &&
    (entry.leftAt == null || timeOf(entry.leftAt) !== null),
  );

const ownMember = (transport) =>
  list(transport?.members).find((item) => item?.memberId === transport.memberId);

/** The signed-in member's own entries as the server answered them. */
export const ownEntries = (transport) => list(ownMember(transport)?.entries).filter(validEntry);

/** Whether a tap's first attempt is still on its way (`now` is this device's time): it shows only afterwards. */
export const isDirect = (item, now) =>
  Number.isFinite(item.directUntil) &&
  item.directUntil > now &&
  item.directUntil - now <= MAX_DIRECT_MS;

const amountsOf = (entries, type) => {
  const own = entries.filter((entry) => entry.type === type);
  const sum = (value) => own.reduce((result, entry) => result + value(entry), 0);
  return {
    rides: own.length,
    stations: sum((entry) => stationsOf(entry.stations) ?? 0),
    missingStations: countsStations(type)
      ? sum((entry) => (stationsOf(entry.stations) === null ? 1 : 0))
      : 0,
    countedSeconds: sum((entry) => amountOf(entry.countedSeconds) ?? 0),
  };
};

/**
 * From when each entry of a type is above the limit, and when an open one's time is up, as the server counts. `used` is
 * what is used beside these entries.
 */
const markLimits = (entries, unit, total, end, running, used) => {
  const allowed = unit === 'unlimited' ? null : amountOf(total.allowed);
  const visitLimit = unit === 'minutes' ? amountOf(total.visitLimit) : null;
  let sum = used;
  for (const entry of entries.sort((a, b) => timeOf(a.enteredAt) - timeOf(b.enteredAt))) {
    const open = entry.leftAt == null;
    entry.overFrom = null;
    entry.timeLimitAt = null;
    if (unit === 'minutes') {
      const limits = [allowed === null ? null : allowed - sum, visitLimit].filter(
        (value) => value !== null,
      );
      if (limits.length) {
        const rest = Math.min(...limits) - entry.countedSeconds;
        const reached = (open ? end : timeOf(entry.leftAt)) + rest * 1000;
        const reachedAt = isoOf(Math.max(reached, timeOf(entry.enteredAt)));
        if (open ? rest <= 0 : rest < 0) entry.overFrom = reachedAt;
        if (open && running) entry.timeLimitAt = reachedAt;
      }
      sum += entry.countedSeconds;
    } else {
      sum += unit === 'stations' ? (stationsOf(entry.stations) ?? 0) : 1;
      if (allowed !== null && sum > allowed) entry.overFrom = entry.enteredAt;
    }
  }
};

/**
 * The server's answer as it would be if the saved taps in `queue` had arrived: entries they add, end or change
 * (`queued`), and totals and limits counted with them up to now. Refused taps change nothing. A tap that did arrive
 * counts until an answer is at least as new as its own (another page may have sent it).
 */
export const projectTransport = (transport, queue, offsetMs, now = Date.now()) => {
  const own = ownMember(transport);
  const answered = timeOf(transport?.serverTime);
  const unknown = (item) => timeOf(item.answeredAt) > answered;
  const items = list(queue?.items).filter((item) =>
    item.state === 'waiting' ? !isDirect(item, now) : item.state === 'sent' && unknown(item),
  );
  if (!own || !items.length) return transport;

  const end = Math.max(answered, serverNow(offsetMs, now));
  const running = transport.running === true;
  const stored = list(own.entries).filter(validEntry);
  const entries = stored.map((entry) => ({ ...entry }));
  // Time counts only while the game runs; when it stopped in between is not known here.
  const countUntil = (entry, time) => {
    const counted = amountOf(entry.countedSeconds) ?? 0;
    entry.countedSeconds = running
      ? Math.max(0, Math.floor(counted + (time - answered) / 1000))
      : counted;
  };
  const touched = new Set();
  const change = (entry, item, { leftAt, stations }) => {
    if (leftAt && entry.leftAt == null) {
      if (!entry.local) countUntil(entry, timeOf(leftAt));
      entry.leftAt = leftAt;
    }
    if (stations !== undefined && countsStations(entry.type)) entry.stations = stations;
    if (item.state === 'waiting') entry.queued = true;
    touched.add(entry.type);
  };
  for (const item of items) {
    let entry = item.entryId ? entries.find((candidate) => candidate.id === item.entryId) : null;
    if (!entry && item.kind === 'enter' && !item.entryId && item.tried.length) {
      entry = entries.find((candidate) => {
        const later = timeOf(candidate.enteredAt) - timeOf(item.enteredAt);
        return (
          !candidate.local &&
          candidate.type === item.type &&
          candidate.createdBy === 'member' &&
          later >= -LOST_ANSWER_EARLY_MS &&
          later <= LOST_ANSWER_LATE_MS
        );
      });
      // Further taps on it belong to the saved one, whose key the server knows.
      if (entry) entry.id = item.id;
    }
    if (entry) change(entry, item, item);
    // An entry the server knew and no longer names was deleted.
    else if (item.kind === 'enter' && (!item.entryId || unknown(item))) {
      const previous =
        item.leave && entries.find((candidate) => candidate.id === item.leave.entryId);
      if (previous) {
        change(previous, item, { leftAt: item.enteredAt, stations: item.leave.stations });
      }
      const last = timeOf(item.leftAt) ?? end;
      const until = running ? last : Math.min(last, answered);
      entries.push({
        id: item.entryId ?? item.id,
        type: item.type,
        enteredAt: item.enteredAt,
        leftAt: item.leftAt,
        stations: item.stations ?? null,
        countedSeconds: Math.max(0, Math.floor((until - timeOf(item.enteredAt)) / 1000)),
        createdBy: 'member',
        local: true,
        queued: item.state === 'waiting',
      });
      touched.add(item.type);
    }
  }
  for (const entry of entries) {
    if (entry.leftAt == null && !entry.local) countUntil(entry, end);
  }
  const totals = TRANSPORT_TYPES.map((type) => {
    const total = list(own.totals).find((item) => item?.type === type) ?? {};
    const unit = list(transport.types).find((item) => item?.type === type)?.unit ?? 'unlimited';
    const before = amountsOf(stored, type);
    const after = amountsOf(entries, type);
    const added = (name) => Math.max(0, (amountOf(total[name]) ?? 0) + after[name] - before[name]);
    const counted = { rides: 'rides', stations: 'stations', minutes: 'countedSeconds' }[unit];
    if (touched.has(type)) {
      const typed = entries.filter((entry) => entry.type === type);
      const beside = counted ? Math.max(0, (amountOf(total.used) ?? 0) - before[counted]) : 0;
      markLimits(typed, unit, total, end, running, beside);
    }
    return {
      ...total,
      type,
      rides: added('rides'),
      stations: added('stations'),
      missingStations: added('missingStations'),
      countedSeconds: added('countedSeconds'),
      used:
        amountOf(total.used) === null || !counted
          ? null
          : Math.max(0, total.used + after[counted] - before[counted]),
    };
  });
  return {
    ...transport,
    serverTime: isoOf(end),
    members: transport.members.map((member) =>
      member === own ? { ...member, totals, entries } : member,
    ),
  };
};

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

// The newest first; an entry only this phone knows is newer than any the server knows.
const newestFirst = (a, b) => {
  const later = timeOf(b.enteredAt) - timeOf(a.enteredAt);
  if (later) return later;
  if (typeof a.id === 'number' && typeof b.id === 'number') return b.id - a.id;
  return (typeof a.id === 'number') - (typeof b.id === 'number');
};

const memberView = (transport, member, offsetMs, now, refs = new Map()) => {
  const current = serverNow(offsetMs, now);
  // Time counts only while the game runs.
  const tick = transport.running
    ? Math.max(0, Math.floor((current - timeOf(transport.serverTime)) / 1000))
    : 0;
  const raw = list(member.entries).filter(validEntry).sort(newestFirst);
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
  const entries = raw.map((entry) => {
    const open = entry.leftAt == null;
    const overFrom = timeOf(entry.overFrom);
    return {
      id: entry.id,
      // Stays the same when an entry of this phone gets its ID from the server.
      ref: refs.get(entry.id) ?? String(entry.id),
      type: entry.type,
      enteredAt: entry.enteredAt,
      leftAt: entry.leftAt ?? null,
      open,
      stations: countsStations(entry.type) ? stationsOf(entry.stations) : null,
      stationsMissing: missing(entry),
      countedSeconds: (amountOf(entry.countedSeconds) ?? 0) + (open ? tick : 0),
      over: overFrom !== null && overFrom <= current,
      notSent: entry.queued === true,
      addedByOperator: entry.createdBy === 'operator',
      // Only a change by someone else says anything to the member.
      changedBy:
        typeof entry.changedBy === 'string' &&
        entry.changedBy.trim() &&
        entry.changedBy !== member.name
          ? entry.changedBy
          : null,
    };
  });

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
 * and all entries, newest first. The saved taps in `queue` count as if they had arrived; `waiting` says that there
 * are some. Null when there is nothing to show: no active type and no entry, or no data.
 */
export const transportView = (transport, offsetMs, now = Date.now(), queue = null) => {
  const projected = projectTransport(transport, queue, offsetMs, now);
  const member = ownMember(projected);
  if (!member) return null;
  const items = list(queue?.items);
  const refs = new Map(
    items
      .filter((item) => item.kind === 'enter' && item.entryId)
      .map((item) => [item.entryId, item.id]),
  );
  const view = memberView(projected, member, offsetMs, now, refs);
  view.waiting = items.some((item) => item.state === 'waiting' && !isDirect(item, now));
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

const chosenTime = (time, original, current) =>
  original && original.time === time ? original.at : timeOfDay(time, current);

/**
 * When an entry that started at `enteredAt` (ms) ended, as a time of day: `{ at, problem }` like enterTime. `id` is
 * the entry's own ID, if it exists already, and `leaving` the open entry that ends when this one starts.
 */
export const leaveTime = (
  view,
  { id = null, enteredAt, time, original = null, leaving = null },
) => {
  const at = chosenTime(time, original, view.current);
  if (at === null) return { at: null, problem: { code: 'noTime' } };
  if (at > view.current + FUTURE_TOLERANCE_MS) return { at, problem: { code: 'future' } };
  if (at <= enteredAt) return { at, problem: { code: 'order' } };
  const overlap = view.entries.find(
    (entry) =>
      entry.id !== id &&
      entry.id !== leaving?.id &&
      timeOf(entry.enteredAt) < at &&
      (entry.leftAt === null || timeOf(entry.leftAt) > enteredAt),
  );
  return { at, problem: overlap ? { code: 'overlap', entry: overlap } : null };
};

/**
 * When a new entry starts, in server time: `{ at, problem }`. `when` is one of ENTER_TIMES and `time` the chosen
 * time of day ("14:05"). The problem (a refusal code, with the entry in the way) only covers what this device
 * knows; the server checks everything again. `original` is the start of a refused tap as `{ time, at }`: as long as
 * its time of day stays, so do its seconds and its day.
 */
export const enterTime = (view, { when, time, original = null }) => {
  const { current, open, entries } = view;
  if (when === 'now') return { at: current, problem: null };
  let at = when === 'other' ? chosenTime(time, original, current) : current - when * MINUTE_MS;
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

// While taps wait for a connection, a live ping can only start when this one arrives too.
const consequenceOf = (view, onExceeded) => {
  if (onExceeded !== 'automatic') return 'operator';
  return view.waiting ? 'whenSent' : 'live';
};

/**
 * What entering `type` at `at` would make: `{ amount, leftSeconds, exceeded, consequence }`. `exceeded` is null,
 * `limit` (rides or stations), `game` or `visit` (time used up); `consequence` is `live` (a live ping starts at
 * once), `whenSent` (as soon as this is sent), `continues` (the one of the open entry goes on) or `operator` (they
 * decide). An open entry ends at the same moment, with `leaveStations` (null: its stored number stays, as in
 * `enterRequest`). With `leftAt` the entry is finished already, so only the operator decides, and the open entry ends
 * only with `leaves`. `live` are the person's own live pings (`status.live`). Null without anything to say.
 */
export const enterPreview = (
  view,
  {
    type,
    stations = null,
    leaveStations = null,
    at,
    leftAt = null,
    leaves = leftAt === null,
    live = [],
  },
) => {
  const item = view.types.find((entry) => entry.type === type);
  if (!item || at === null) return null;
  const { unit, used, allowed, visitLimit } = item.total;
  // With `Change line` the open entry has the same type, and its live ping moves on to the new ride.
  const same = leaves && view.open?.type === type ? view.open : null;
  const running =
    same !== null &&
    list(live).some(
      (item) => item?.source === 'penalty' && item.penaltyType === type && item.endsAt == null,
    );
  const result = (values) => {
    const consequence = values.exceeded
      ? consequenceOf(view, leftAt === null ? item.onExceeded : 'operator')
      : null;
    return {
      amount: null,
      leftSeconds: null,
      ...values,
      consequence: consequence === 'live' && running ? 'continues' : consequence,
    };
  };
  const back = Math.max(0, (view.current - at) / 1000);
  if (unit === 'minutes' && leftAt !== null) {
    if (allowed === null && visitLimit === null) return null;
    const seconds = Math.max(0, (leftAt - at) / 1000);
    const after = Math.max(0, used - (same ? back : 0)) + seconds;
    const over = allowed !== null && after > allowed;
    const visitOver = visitLimit !== null && seconds > visitLimit;
    return result({
      amount: amountView({ unit, used: after, allowed, exceeded: over }),
      exceeded: (over && 'limit') || (visitOver && 'visit') || null,
    });
  }
  if (unit === 'minutes') {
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
    else if (!view.open?.over) consequence = consequenceOf(view, item.onExceeded);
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
  whenSent: 'gameTransportLivePingWhenSent',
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
 * Entering, and leaving the open entry (`leave`) at the same moment. "Now" names no time: the server uses its own,
 * or `tappedAt` (ISO) if the request arrives long after the tap. `leftAt` (ISO) makes an entry that is finished
 * already. `memberId` is whose tap it is: another account may have signed in on another page.
 * Every request is `{ method, url, body }`.
 */
export const enterRequest = ({
  type,
  stations = null,
  when,
  at,
  leftAt = null,
  clientKey,
  leave = null,
  leaveStations = null,
  tappedAt = null,
  memberId = null,
}) => ({
  method: 'POST',
  url: `${TRANSPORT_URL}/entries`,
  body: {
    type,
    ...(countsStations(type) && stations !== null ? { stations } : {}),
    ...(when === 'now' ? {} : { enteredAt: isoOf(at) }),
    ...(leftAt ? { leftAt } : {}),
    clientKey,
    ...(leave ? { leave: { entryId: leave.id, ...changedStations(leave, leaveStations) } } : {}),
    ...(tappedAt ? { tappedAt } : {}),
    ...(memberId ? { memberId } : {}),
  },
});

/** Leaving at `leftAt` (ISO), or now (see `tappedAt` of enterRequest). */
export const leaveRequest = (entry, stations = null, { leftAt = null, tappedAt = null } = {}) => ({
  method: 'POST',
  url: `${TRANSPORT_URL}/entries/${entry.id}/leave`,
  body: {
    ...changedStations(entry, stations),
    ...(leftAt ? { leftAt } : {}),
    ...(tappedAt ? { tappedAt } : {}),
  },
});

/** Another number of stations in place of `expectedStations`; the server refuses it if another one is stored. */
export const stationsRequest = (entry, stations, expectedStations) => ({
  method: 'PUT',
  url: `${TRANSPORT_URL}/entries/${entry.id}/stations`,
  body: { stations, expectedStations },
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
  // Refusals without a code of the server: 403 and 404.
  noAccess: 'gameTransportErrorNoAccess',
  gone: 'gameTransportErrorGone',
};

/** Why the server refused a request (422), from the text of its answer; else null. */
export const refusalOf = (text) => {
  try {
    const body = JSON.parse(text);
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

/**
 * A refusal or time problem as text; a code without a text of its own shows the server's message, and a failure
 * without either a general text.
 */
export const refusalText = (t, { code, message, entry }) =>
  refusalKeys[code]
    ? t(refusalKeys[code], { entry: entry ? ` (${entryLabel(t, entry)})` : '' })
    : message || t('gameTransportErrorFailed');

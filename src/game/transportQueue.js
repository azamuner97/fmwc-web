// Taps on rides and buildings that did not reach the server: they wait in this phone's localStorage, per account and
// game session, and are sent in order with the time of the tap once there is a connection.
//
// An item is what one entry shall become, not one tap: leaving an entry that waits itself ends that item, so both
// taps are sent as one finished entry. `enter` items make an entry (their `id` is its clientKey, so sending them
// again never makes a second one), `change` items end or correct one the server knows. An item is
//   waiting   not sent yet, or not completely; a repetition compares what the server stored with what was wanted
//   refused   the server said no; the member reads why and enters it again or discards it
//   sent      arrived; kept for a moment, for pages that have not read the entry yet
// While `directUntil` lies ahead, the item's first attempt is on its way from the page it was tapped in. It is stored
// before that attempt, so a page that closes meanwhile loses nothing.
//
// A reset of the game deletes the entries on the server and starts a new notification generation. An item remembers
// the generation of its tap: another one now, started after the tap, means that its game no longer exists.

import apiFetch from '../common/util/apiFetch.js';
import { positiveId } from './gameView.js';
import {
  MAX_STATIONS,
  TRANSPORT_TYPES,
  amountText,
  countsStations,
  enterRequest,
  entryLabel,
  isDirect,
  leaveRequest,
  newClientKey,
  ownEntries,
  refusalOf,
  stationsRequest,
  timeOf,
  validGameTransport,
} from './transportView.js';

/** A tap waits this long for its first answer; after that it is saved. */
export const DIRECT_TIMEOUT_MS = 8000;
const REQUEST_TIMEOUT_MS = 15000;
// Another page leaves a first attempt alone for this long.
const DIRECT_MS = DIRECT_TIMEOUT_MS + 4000;
/** Saved taps are tried again this often. */
export const QUEUE_RETRY_MS = 15000;
// The page's idea of the server's time can be this far off; times that collide by less are moved past each other.
const CLOCK_TOLERANCE_MS = 15000;
// The server's times of an entry that differ by more are shown to the member.
const SAME_TIME_MS = 60000;
// An item needs three requests at most (enter, leave, stations), and a few more if it changes meanwhile.
const MAX_STEPS = 12;
const SENT_KEPT = 10;
const NOTICES_KEPT = 10;
const LEASE_MS = REQUEST_TIMEOUT_MS + 5000;
const LEASE_SETTLE_MS = 60;

const VERSION = 1;
const KEY_PATTERN = /^gameTransportQueue:(\d+):(\d+)$/;
const ID_PATTERN = /^[A-Za-z0-9:._-]{1,64}$/;
const STATES = new Set(['waiting', 'refused', 'sent']);
const NOTICE_REASONS = new Set(['reset', 'account', 'session', 'differs', 'damaged']);

export const queueKey = ({ userId, gameSessionId }) =>
  `gameTransportQueue:${userId}:${gameSessionId}`;

const isoOf = (time) => new Date(time).toISOString();
const list = (value) => (Array.isArray(value) ? value : []);

// Reading ------------------------------------------------------------------------------------------------

const isStations = (value) =>
  value === null || (Number.isSafeInteger(value) && value >= 0 && value <= MAX_STATIONS);
const isOptionalStations = (value) => value === undefined || isStations(value);
const isId = (value) => typeof value === 'string' && ID_PATTERN.test(value);
const isOptionalTime = (value) => value == null || timeOf(value) !== null;
const textOrNull = (value) => (typeof value === 'string' ? value : null);

const parseRefusal = (value) => ({
  code: textOrNull(value?.code),
  message: textOrNull(value?.message),
  entry:
    positiveId(value?.entry?.id) &&
    TRANSPORT_TYPES.includes(value.entry.type) &&
    timeOf(value.entry.enteredAt) !== null &&
    isOptionalTime(value.entry.leftAt)
      ? value.entry
      : null,
});

const parseItem = (value) => {
  if (
    !value ||
    !isId(value.id) ||
    !(value.kind === 'enter' || (value.kind === 'change' && positiveId(value.entryId))) ||
    !STATES.has(value.state) ||
    !TRANSPORT_TYPES.includes(value.type) ||
    timeOf(value.at) === null ||
    timeOf(value.enteredAt) === null ||
    ![value.leftAt, value.endedAt, value.answeredAt].every(isOptionalTime) ||
    ![value.stations, value.stationsBefore].every(isOptionalStations) ||
    !(value.entryId == null || positiveId(value.entryId)) ||
    !(
      value.leave == null ||
      (positiveId(value.leave.entryId) &&
        TRANSPORT_TYPES.includes(value.leave.type) &&
        isOptionalStations(value.leave.stations) &&
        list(value.leave.own).every(isStations))
    )
  ) {
    return null;
  }
  return {
    id: value.id,
    kind: value.kind,
    state: value.state,
    // The tap itself, in server time, and the game it belongs to.
    at: value.at,
    generation: textOrNull(value.generation),
    // The server's own time stands for this tap when it arrives at once.
    now: value.now === true,
    type: value.type,
    enteredAt: value.enteredAt,
    leftAt: value.leftAt ?? null,
    // When the entry had ended already, for its name.
    endedAt: value.endedAt ?? null,
    ...(value.stations === undefined ? {} : { stations: value.stations }),
    // The number the member saw at the tap.
    ...(value.stationsBefore === undefined ? {} : { stationsBefore: value.stationsBefore }),
    leave: value.leave
      ? {
          entryId: value.leave.entryId,
          type: value.leave.type,
          ...(value.leave.stations === undefined ? {} : { stations: value.leave.stations }),
          // The numbers it may have without anybody else's doing, see `nextStep`.
          own: list(value.leave.own),
        }
      : null,
    entryId: value.entryId ?? null,
    answeredAt: value.answeredAt ?? null,
    // The numbers of stations that may have reached the server.
    tried: list(value.tried).filter(isStations),
    directUntil: Number.isFinite(value.directUntil) ? value.directUntil : null,
    refusal: value.state === 'refused' ? parseRefusal(value.refusal) : null,
  };
};

const parseNotice = (value) =>
  value && isId(value.id) && NOTICE_REASONS.has(value.reason)
    ? {
        id: value.id,
        reason: value.reason,
        count: positiveId(value.count) ?? 0,
        taps: list(value.taps).map(parseItem).filter(Boolean),
      }
    : null;

export const emptyQueue = (memberId) => ({ version: VERSION, memberId, items: [], notices: [] });

/**
 * The queue in a stored text, with only valid items. What can't be read is left out, and a notice says so: the
 * member may have to enter it again.
 */
export const parseQueue = (text, memberId = null) => {
  if (text == null) return emptyQueue(memberId);
  let value = null;
  try {
    value = JSON.parse(text);
  } catch {
    // Damaged as a whole.
  }
  const known =
    value?.version === VERSION && Array.isArray(value.items) && Array.isArray(value.notices);
  const ids = new Set();
  const items = known
    ? value.items.map(parseItem).filter((item) => item && !ids.has(item.id) && ids.add(item.id))
    : [];
  const notices = known ? value.notices.map(parseNotice).filter(Boolean) : [];
  if (
    (!known || items.length < value.items.length) &&
    !notices.some((notice) => notice.reason === 'damaged')
  ) {
    notices.push({ id: 'damaged', reason: 'damaged', count: 0, taps: [] });
  }
  return {
    version: VERSION,
    memberId: (known && positiveId(value.memberId)) || memberId,
    items,
    notices,
  };
};

// Taps ---------------------------------------------------------------------------------------------------

/** What waits for the server or the member. */
const isPending = (item) => item.state !== 'sent';
const isWaiting = (item) => item.state === 'waiting';

/**
 * Where a tap on an entry belongs: the item that still speaks for it (`item`), or the server's entry (`entryId`).
 * An item before the entry's end by a later one no longer does.
 */
const targetOf = (items, entry) => {
  let entryId = entry.id;
  if (typeof entryId === 'string') {
    const item = items.find((candidate) => candidate.id === entry.id);
    if (!item) return {};
    if (isPending(item)) return { item };
    entryId = item.entryId;
  }
  for (const item of items.slice().reverse()) {
    if (isWaiting(item) && item.entryId === entryId) return { item };
    if (isWaiting(item) && item.leave?.entryId === entryId) break;
  }
  return { entryId };
};

// The numbers an item's entry may have without anybody else's doing: the one at the tap and those sent for it. Any
// other is someone else's correction, which stays.
const ownStations = (item) =>
  item.kind === 'enter' ? item.tried : [item.stationsBefore ?? null, ...item.tried];

const otherStations = (entry, wanted) =>
  wanted !== undefined &&
  Boolean(entry) &&
  countsStations(entry.type) &&
  (entry.stations ?? null) !== wanted;

// Only a number that differs from the stored one is sent when leaving; an emptied field keeps it.
const leavingStations = (entry, stations) =>
  countsStations(entry.type) && stations != null && stations !== entry.stations ? { stations } : {};

/** A tap as an item of its own; null when its entry is gone. */
const newItem = (items, action) => {
  const base = {
    id: action.clientKey,
    kind: 'change',
    state: 'waiting',
    at: isoOf(action.at),
    generation: action.generation ?? null,
    now: action.now === true,
    leave: null,
    leftAt: null,
    endedAt: null,
    entryId: null,
    answeredAt: null,
    tried: [],
    directUntil: null,
    refusal: null,
  };
  if (action.kind === 'enter') {
    const { type, leave } = action;
    const leaveId = leave ? targetOf(items, leave).entryId : null;
    return {
      ...base,
      kind: 'enter',
      type,
      // A time slightly ahead is now, as for the server.
      enteredAt: isoOf(action.now ? action.at : Math.min(action.enteredAt, action.at)),
      leftAt: action.leftAt == null ? null : isoOf(Math.min(action.leftAt, action.at)),
      ...(countsStations(type) ? { stations: action.stations ?? null } : {}),
      leave: leaveId
        ? {
            entryId: leaveId,
            type: leave.type,
            ...leavingStations(leave, action.leaveStations),
            own: [leave.stations ?? null],
          }
        : null,
    };
  }
  const { entry } = action;
  const entryId = targetOf(items, entry).entryId ?? null;
  if (!entryId) return null;
  return {
    ...base,
    type: entry.type,
    enteredAt: entry.enteredAt,
    entryId,
    stationsBefore: entry.stations ?? null,
    ...(action.kind === 'leave'
      ? {
          leftAt: isoOf(action.now ? action.at : Math.min(action.leftAt, action.at)),
          ...leavingStations(entry, action.stations),
        }
      : { endedAt: entry.leftAt ?? null, stations: action.stations }),
  };
};

/** The refused items a new tap takes the place of: the one entered again, and the same wish for the same entry. */
const replacedIds = (items, action) => {
  const entry = action.kind === 'enter' ? action.leave : action.entry;
  const entryId = entry ? targetOf(items, entry).entryId : null;
  const leaves = action.kind !== 'stations';
  return new Set(
    items
      .filter(
        (item) =>
          item.state === 'refused' &&
          (item.id === action.replaces ||
            (entryId && item.entryId === entryId && Boolean(item.leftAt) === leaves)),
      )
      .map((item) => item.id),
  );
};

const insert = (items, position, ...added) => [
  ...items.slice(0, position),
  ...added,
  ...items.slice(position),
];

const without = (doc, ids) => ({ ...doc, items: doc.items.filter((item) => !ids.has(item.id)) });

/**
 * The queue with one more tap: `{ kind: 'enter', type, stations, now, enteredAt, leftAt, leave, leaveStations }`,
 * `{ kind: 'leave', entry, stations, now, leftAt }` or `{ kind: 'stations', entry, stations }`, always with `at` (the
 * server's time of the tap, ms), `clientKey`, `generation` and, for a refused tap entered again, `replaces`. `entry`
 * and `leave` are entries of transportView. Null when the entry is gone.
 */
export const addTap = (doc, action) => {
  const replaced = replacedIds(doc.items, action);
  const first = doc.items.findIndex((item) => replaced.has(item.id));
  let items = doc.items.filter((item) => !replaced.has(item.id));
  // A tap entered again keeps its place, because later ones may build on it.
  let position = first < 0 ? items.length : first;
  const update = (id, change) => {
    items = items.map((item) => (item.id === id ? { ...item, ...change } : item));
  };

  if (action.kind !== 'enter') {
    const { item } = targetOf(items, action.entry);
    if (item) {
      if (action.kind === 'stations') update(item.id, { stations: action.stations });
      else {
        const left = action.now ? action.at : Math.min(action.leftAt, action.at);
        update(item.id, {
          leftAt: isoOf(Math.max(left, timeOf(item.enteredAt) + 1)),
          ...leavingStations(action.entry, action.stations),
        });
      }
      return { ...doc, items };
    }
    const added = newItem(items, action);
    return added && { ...doc, items: insert(items, position, added) };
  }

  const added = newItem(items, action);
  const after = [];
  const { item: previous } = action.leave ? targetOf(items, action.leave) : {};
  const stations = action.leave ? leavingStations(action.leave, action.leaveStations) : {};
  if (previous?.kind === 'enter') {
    // Both wait: the ride so far is sent as a finished one, and then the new one.
    if (timeOf(added.enteredAt) <= timeOf(previous.enteredAt)) {
      added.enteredAt = isoOf(timeOf(previous.enteredAt) + 1);
    }
    update(previous.id, { leftAt: added.enteredAt, ...stations });
  } else if (previous) {
    // A saved number of stations goes along with leaving. Sent on its own first, it would count as a change during
    // the ride and could start a live ping just when the ride is over.
    if (items.indexOf(previous) < position) position -= 1;
    items = items.filter((item) => item !== previous);
    const saved = previous.stations ?? null;
    added.leave = {
      entryId: previous.entryId,
      type: previous.type,
      ...(saved === null ? {} : { stations: saved }),
      ...stations,
      own: ownStations(previous),
    };
    if (previous.stations === null && !('stations' in stations)) {
      after.push({ ...previous, endedAt: added.enteredAt });
    }
  }
  return { ...doc, items: insert(items, position, added, ...after) };
};

// Sending ------------------------------------------------------------------------------------------------

/**
 * The request that carries out an item of `memberId`. Its first attempt (`direct`) leaves "now" to the server's clock,
 * with the time of the tap in case it is on its way for long.
 */
const itemRequest = (item, memberId, direct = false) => {
  const now = direct && item.now;
  const tappedAt = now ? item.at : null;
  if (item.kind === 'enter') {
    return enterRequest({
      type: item.type,
      stations: item.stations ?? null,
      when: now ? 'now' : 'other',
      at: timeOf(item.enteredAt),
      leftAt: item.leftAt,
      clientKey: item.id,
      leave: item.leave && { id: item.leave.entryId, type: item.leave.type },
      leaveStations: item.leave?.stations ?? null,
      tappedAt,
      memberId,
    });
  }
  const entry = { id: item.entryId, type: item.type };
  return item.leftAt
    ? leaveRequest(entry, item.stations ?? null, now ? { tappedAt } : { leftAt: item.leftAt })
    : stationsRequest(entry, item.stations ?? null, item.stationsBefore ?? null);
};

/**
 * A new entry as the server can take it: the entry it ends may have been deleted or changed meanwhile, and the tap
 * came after the start of that one and after the end of the one before, whatever the two clocks say and however late
 * the first attempt for that one arrived. A number of stations someone else corrected stays.
 */
const fitted = (item, entries) => {
  const previous = item.leave && entries.find((entry) => entry.id === item.leave.entryId);
  const { stations, ...leave } = item.leave ?? {};
  const counts =
    stations !== undefined &&
    previous &&
    countsStations(previous.type) &&
    leave.own.includes(previous.stations ?? null);
  const entered = timeOf(item.enteredAt);
  const earliest = entries
    .map((entry) => {
      if (entry.leftAt != null) return timeOf(entry.leftAt);
      return entry === previous ? timeOf(entry.enteredAt) + 1 : -Infinity;
    })
    .filter((time) => time > entered && time - entered <= CLOCK_TOLERANCE_MS)
    .reduce((first, second) => Math.max(first, second), entered);
  return {
    ...item,
    leave: previous ? { ...leave, type: previous.type, ...(counts ? { stations } : {}) } : null,
    enteredAt: isoOf(earliest),
    leftAt:
      item.leftAt && timeOf(item.leftAt) <= earliest && earliest > entered
        ? isoOf(earliest + 1)
        : item.leftAt,
  };
};

const farApart = (first, second) => Math.abs(timeOf(first) - timeOf(second)) > SAME_TIME_MS;

/**
 * What is missing for an item, given the server's newest answer: a `request`, a `refusal` (its entry was deleted), or
 * nothing (`done`; `differs` if the entry is not as wanted, because someone else ended or changed it).
 */
export const nextStep = (item, transport) => {
  const entries = ownEntries(transport);
  if (!item.entryId) return { request: itemRequest(fitted(item, entries), transport.memberId) };
  const entry = entries.find((candidate) => candidate.id === item.entryId);
  if (!entry) return { refusal: { code: 'gone', message: null, entry: null } };
  const stored = entry.stations ?? null;
  const own = ownStations(item);
  const wanted = otherStations(entry, item.stations);
  if (item.leftAt && entry.leftAt == null) {
    const entered = timeOf(entry.enteredAt);
    const left = timeOf(item.leftAt);
    const leftAt =
      left <= entered && entered - left <= CLOCK_TOLERANCE_MS ? isoOf(entered + 1) : item.leftAt;
    return {
      request: leaveRequest(entry, wanted && own.includes(stored) ? item.stations : null, {
        leftAt,
      }),
    };
  }
  if (wanted && own.includes(stored)) {
    return { request: stationsRequest(entry, item.stations, stored) };
  }
  return {
    done: true,
    differs:
      (item.kind === 'enter' && farApart(entry.enteredAt, item.enteredAt)) ||
      Boolean(item.leftAt && farApart(entry.leftAt, item.leftAt)) ||
      wanted ||
      (item.kind === 'enter' &&
        otherStations(
          entries.find((candidate) => candidate.id === item.leave?.entryId),
          item.leave?.stations,
        )),
  };
};

/**
 * Whether an item has to wait for the member: an earlier tap that should have ended the open entry was refused, so
 * entering something else would be refused too.
 */
export const isHeld = (items, item, transport) => {
  if (!isWaiting(item) || item.kind !== 'enter' || item.entryId) return false;
  const open = ownEntries(transport).find((entry) => entry.leftAt == null);
  if (!open || item.leave?.entryId === open.id) return false;
  return items
    .slice(0, items.indexOf(item))
    .some(
      (earlier) =>
        earlier.state === 'refused' &&
        ((earlier.entryId === open.id && earlier.leftAt) || earlier.leave?.entryId === open.id),
    );
};

/** The item to send now: the first one that waits, except held ones; null while a first attempt is on its way. */
export const nextItem = (items, transport, now) => {
  const next = items.find((item) => isWaiting(item) && !isHeld(items, item, transport));
  return next && !isDirect(next, now) ? next : null;
};

// Proxies answer these while the server is away; 401 and 429 are answered later as well.
const UNSENT_STATUSES = new Set([401, 408, 425, 429, 502, 503, 504]);
const isUnsentStatus = (status) => UNSENT_STATUSES.has(status) || (status >= 520 && status <= 530);
const statusCodes = { 403: 'noAccess', 404: 'gone' };

/**
 * What an answer means: `{ transport }` (done), `{ refusal }`, or `{ unsent: true }` when it did not come from the
 * game (a proxy, a login page of a public Wi-Fi) or another account is signed in, and the tap has to be sent again.
 */
export const readAnswer = ({ status, body }) => {
  if (status >= 200 && status < 300) {
    try {
      const transport = JSON.parse(body);
      if (validGameTransport(transport)) return { transport };
    } catch {
      // Not the game's answer.
    }
    return { unsent: true };
  }
  if (isUnsentStatus(status)) return { unsent: true };
  const refusal = refusalOf(body);
  if (refusal?.code === 'otherMember') return { unsent: true };
  return { refusal: refusal ?? { code: statusCodes[status] ?? null, message: null, entry: null } };
};

// Notices ------------------------------------------------------------------------------------------------

const withNotice = (doc, notice) => ({
  ...doc,
  notices: [...doc.notices, { count: notice.taps.length, ...notice }].slice(-NOTICES_KEPT),
});

/** The queue without the taps of a game that was reset meanwhile, and a notice that names them. */
export const applyReset = (doc, { generation, resetAt }, noticeId) => {
  const reset = timeOf(resetAt);
  if (!generation || reset === null) return doc;
  const old = doc.items.filter(
    (item) => item.generation && item.generation !== generation && timeOf(item.at) < reset,
  );
  if (!old.length) return doc;
  const next = without(doc, new Set(old.map((item) => item.id)));
  const taps = old.filter(isPending);
  return taps.length ? withNotice(next, { id: noticeId, reason: 'reset', taps }) : next;
};

/** A tap in words: "Enter · Public transport since 14:02 · 4 stations". */
export const tapText = (t, item) => {
  const building = item.type === 'building';
  const stations =
    item.stations == null
      ? null
      : amountText(t, { unit: 'stations', used: item.stations, allowed: null });
  const label = entryLabel(t, { ...item, leftAt: item.leftAt ?? item.endedAt });
  let name = t('gameTransportStations');
  if (item.kind === 'enter' && !item.entryId) {
    name = t(building ? 'gameTransportEnterBuilding' : 'gameTransportEnterRide');
  } else if (item.leftAt) {
    name = t(building ? 'gameTransportLeaveBuilding' : 'gameTransportLeaveRide');
  }
  return [name, label, stations].filter(Boolean).join(' · ');
};

/**
 * What the card says about the queue: how many taps wait for a connection, whether the phone could not save them, the
 * refused ones with how each can be entered `again` (`enter`, `leave`, `stations`, or null when its entry is gone or
 * has ended), whether later taps wait for those (`held`), and the notices. Null when there is nothing to say.
 */
export const queueNotes = (queue, transport, now = Date.now()) => {
  if (!queue) return null;
  const waiting = queue.items.filter((item) => isWaiting(item) && !isDirect(item, now));
  const held = waiting.filter((item) => isHeld(queue.items, item, transport)).length;
  const entries = ownEntries(transport);
  const refused = queue.items
    .filter((item) => item.state === 'refused')
    .map((item) => {
      const entry = entries.find((candidate) => candidate.id === item.entryId);
      let again = 'enter';
      if (item.entryId) {
        again = null;
        if (entry && item.leftAt) again = entry.leftAt == null ? 'leave' : null;
        else if (entry && countsStations(entry.type)) again = 'stations';
      }
      return { item, again };
    });
  if (!waiting.length && !refused.length && !queue.notices.length) return null;
  return {
    waiting: waiting.length - held,
    unsaved: queue.unsaved === true && waiting.length > 0,
    refused,
    held: held > 0,
    notices: queue.notices,
  };
};

// Storage and sender -------------------------------------------------------------------------------------

/** localStorage, or this page's memory for what it does not take (private mode, full, missing). */
const createStore = (getStorage) => {
  const unsaved = new Map();
  const attempt = (work) => {
    try {
      return { value: work(getStorage()) };
    } catch {
      return null;
    }
  };
  return {
    read: (key) =>
      unsaved.has(key)
        ? unsaved.get(key)
        : (attempt((storage) => storage.getItem(key))?.value ?? null),
    write: (key, text) => {
      const saved = attempt((storage) =>
        text === null ? storage.removeItem(key) : storage.setItem(key, text),
      );
      if (saved) unsaved.delete(key);
      else unsaved.set(key, text);
    },
    isUnsaved: (key) => unsaved.has(key) && unsaved.get(key) !== null,
    keys: () =>
      attempt((storage) => Array.from({ length: storage.length }, (_, index) => storage.key(index)))
        ?.value ?? [],
  };
};

const browserRequest = async ({ method = 'GET', url, body }, timeoutMs) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await apiFetch(url, {
      method,
      cache: 'no-store',
      ...(body ? { headers: { 'Content-Type': 'application/json' } } : {}),
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });
    return { status: response.status, body: await response.text() };
  } finally {
    clearTimeout(timer);
  }
};

/**
 * The queue of the signed-in participant. `open` names the member and where changes go; `tap` sends a tap at once or
 * saves it; `flush` sends what waits. Every change starts from what is stored, because other pages of the same
 * account use the same queue; only one page sends at a time (Web Locks, or a lease in the storage without them).
 */
export const createTransportQueue = ({
  getStorage = () => window.localStorage,
  getLocks = () => navigator.locks,
  request = browserRequest,
  now = Date.now,
  delay = (milliseconds) =>
    new Promise((resolve) => {
      setTimeout(resolve, milliseconds);
    }),
  newKey = newClientKey,
} = {}) => {
  const store = createStore(getStorage);
  const pageId = newKey();
  let active = null;
  let shown = null;
  let flushing = null;
  let again = false;

  const load = (session) => parseQueue(store.read(session.key), session.memberId);

  const emit = () => {
    if (!active) return;
    const text = store.read(active.key);
    const unsaved = store.isUnsaved(active.key);
    if (shown && shown.text === text && shown.unsaved === unsaved) return;
    shown = { text, unsaved };
    active.onChange({ ...load(active), unsaved });
  };

  const save = (key, doc) => {
    const sent = doc.items.filter((item) => !isPending(item)).slice(0, -SENT_KEPT);
    const kept = sent.length ? without(doc, new Set(sent.map((item) => item.id))) : doc;
    store.write(key, kept.items.length || kept.notices.length ? JSON.stringify(kept) : null);
  };

  /** Changes the stored queue in one go: nothing else of this page runs between reading and writing. */
  const change = (session, work) => {
    const doc = load(session);
    const next = work(doc);
    if (next === doc) return;
    save(session.key, next);
    if (session === active) emit();
  };

  const changeItem = (session, id, work) =>
    change(session, (doc) =>
      doc.items.some((item) => item.id === id)
        ? { ...doc, items: doc.items.map((item) => (item.id === id ? work(item) : item)) }
        : doc,
    );

  const ask = async (value, timeoutMs) => {
    try {
      return await request(value, timeoutMs);
    } catch {
      return null;
    }
  };
  const send = async (value, timeoutMs) => {
    const answer = await ask(value, timeoutMs);
    return answer ? readAnswer(answer) : { unsent: true };
  };

  // Taps of another account or another game can't be sent any more: the server knows this account's member only.
  const takeOver = (session) => {
    for (const key of store.keys()) {
      const match = KEY_PATTERN.exec(key);
      if (!match || key === session.key) continue;
      const doc = parseQueue(store.read(key));
      const taps = doc.items.filter(isPending);
      if (Number(match[1]) === session.userId) {
        store.write(key, null);
        change(session, (own) => {
          const kept = { ...own, notices: [...own.notices, ...doc.notices].slice(-NOTICES_KEPT) };
          if (taps.length) return withNotice(kept, { id: newKey(), reason: 'session', taps });
          return doc.notices.length ? kept : own;
        });
      } else if (taps.length) {
        // Both people are told; whose taps they were stays with their owner.
        save(key, withNotice({ ...doc, items: [] }, { id: newKey(), reason: 'account', taps }));
        change(session, (own) =>
          withNotice(own, { id: newKey(), reason: 'account', taps: [], count: taps.length }),
        );
      }
    }
    change(session, (doc) => {
      if (doc.memberId === session.memberId) return doc;
      const taps = doc.items.filter(isPending);
      const next = { ...doc, memberId: session.memberId, items: [] };
      return taps.length ? withNotice(next, { id: newKey(), reason: 'session', taps }) : next;
    });
  };

  const withLease = async (name, work) => {
    const key = `gameTransportSender:${name}`;
    const read = () => {
      try {
        return JSON.parse(store.read(key));
      } catch {
        return null;
      }
    };
    const renew = () =>
      store.write(key, JSON.stringify({ owner: pageId, until: now() + LEASE_MS }));
    const lease = read();
    const left = (lease?.until ?? 0) - now();
    if (lease?.owner !== pageId && left > 0 && left <= LEASE_MS) return;
    renew();
    // Two pages can take a free lease at the same moment; the one that wrote last keeps it.
    await delay(LEASE_SETTLE_MS);
    if (read()?.owner !== pageId) return;
    try {
      await work(renew);
    } finally {
      if (read()?.owner === pageId) store.write(key, null);
    }
  };

  const withLock = async (name, work) => {
    let locks = null;
    try {
      locks = getLocks();
    } catch {
      // Not available here.
    }
    if (!locks?.request) return withLease(name, work);
    return locks.request(name, { ifAvailable: true }, (lock) => (lock ? work(() => {}) : null));
  };

  /** Whether the server still knows this member and this game; its newest answer, or null to try again later. */
  const check = async (session) => {
    const [answer, page] = await Promise.all([
      send({ url: '/api/game-transport' }, REQUEST_TIMEOUT_MS),
      ask(
        { url: `/api/game-notifications?gameSessionId=${session.gameSessionId}&limit=1` },
        REQUEST_TIMEOUT_MS,
      ),
    ]);
    const { transport } = answer;
    if (
      active !== session ||
      page?.status !== 200 ||
      // Another account may have signed in on another page.
      transport?.gameSessionId !== session.gameSessionId ||
      transport.memberId !== session.memberId
    ) {
      return null;
    }
    let game;
    try {
      game = JSON.parse(page.body);
    } catch {
      return null;
    }
    change(session, (doc) => applyReset(doc, game ?? {}, newKey()));
    session.onTransport(transport);
    return transport;
  };

  const sendAll = async (session, checked, renew) => {
    let transport = checked;
    const steps = new Map();
    while (active === session) {
      const item = nextItem(load(session).items, transport, now());
      if (!item) return;
      steps.set(item.id, (steps.get(item.id) ?? 0) + 1);
      const step =
        steps.get(item.id) > MAX_STEPS
          ? { refusal: { code: null, message: null, entry: null } }
          : nextStep(item, transport);
      let { refusal } = step;
      if (step.done) {
        change(session, (doc) => {
          const items = doc.items.map((candidate) =>
            candidate.id === item.id ? { ...candidate, state: 'sent' } : candidate,
          );
          const next = { ...doc, items };
          return step.differs
            ? withNotice(next, { id: newKey(), reason: 'differs', taps: [item] })
            : next;
        });
        continue;
      }
      if (step.request) {
        const stations = item.entryId ? step.request.body.stations : (item.stations ?? null);
        if (stations !== undefined && !item.tried.includes(stations)) {
          changeItem(session, item.id, (stored) => ({
            ...stored,
            tried: [...stored.tried, stations],
          }));
        }
        renew();
        // One request after the other: later taps build on earlier ones.
        const answer = await send(step.request, REQUEST_TIMEOUT_MS);
        if (answer.unsent) return;
        refusal = answer.refusal;
        if (answer.transport) {
          transport = answer.transport;
          const entryId = positiveId(transport.entryId) ?? item.entryId;
          // The account can change on another page at any time.
          if (transport.memberId !== session.memberId || !entryId) return;
          if (active === session) session.onTransport(transport);
          // The item as it is now: further taps on its entry may have come in meanwhile.
          changeItem(session, item.id, (stored) => ({
            ...stored,
            entryId,
            answeredAt: transport.serverTime,
          }));
        }
      }
      if (refusal) {
        changeItem(session, item.id, (stored) => ({ ...stored, state: 'refused', refusal }));
      }
    }
  };

  const cycle = async (session) => {
    const pending = load(session).items.filter((item) => isPending(item) && !isDirect(item, now()));
    if (!pending.length) return;
    // Refused taps only need to know about a reset now and then.
    if (!pending.some(isWaiting) && now() - session.checkedAt < QUEUE_RETRY_MS) return;
    await withLock(session.key, async (renew) => {
      const transport = await check(session);
      if (!transport) return;
      session.checkedAt = now();
      await sendAll(session, transport, renew);
    });
  };

  /** Sends everything that waits, in order; one run at a time. */
  const flush = () => {
    if (!active) return Promise.resolve();
    if (flushing) {
      again = true;
      return flushing;
    }
    flushing = (async () => {
      try {
        do {
          again = false;
          await cycle(active);
        } while (again && active);
      } catch {
        // The next attempt follows by itself.
      } finally {
        flushing = null;
      }
    })();
    return flushing;
  };

  return {
    /**
     * Opens the queue of a participant (`userId`, `gameSessionId`, `memberId`), or none (null).
     * `onChange(queue)` gets the queue whenever it changes, `onTransport(transport)` each answer with the member's
     * entries, and `generation()` names the current notification generation, or null while it is not known.
     */
    open: (member, handlers = {}) => {
      active = member
        ? {
            onChange: () => {},
            onTransport: () => {},
            generation: () => null,
            ...handlers,
            ...member,
            key: queueKey(member),
            checkedAt: -Infinity,
          }
        : null;
      shown = null;
      if (!active) return;
      takeOver(active);
      emit();
      flush();
    },

    /**
     * Sends a tap (see addTap, without `generation`). `{ ok: true }`: it arrived, or (`saved`) it waits in the queue.
     * `{ ok: false, refusal }`: the server refused it, and it is not kept.
     */
    tap: async (action) => {
      const session = active;
      const refused = { ok: false, refusal: { code: 'changed' } };
      if (!session) return refused;
      const tap = {
        ...action,
        clientKey: action.clientKey ?? newKey(),
        generation: session.generation(),
      };
      const { items } = load(session);
      if (items.some(isWaiting)) {
        // Taps arrive in order, so this one waits behind the others.
        const next = addTap(load(session), tap);
        if (!next) return refused;
        change(session, () => next);
        flush();
        return { ok: true, saved: true };
      }
      const item = newItem(items, tap);
      if (!item) return refused;
      // Stored first: if the page closes before the answer, the tap is sent when it opens again.
      const direct = {
        ...item,
        directUntil: now() + DIRECT_MS,
        tried: item.kind === 'change' && item.stations === undefined ? [] : [item.stations ?? null],
      };
      change(session, (doc) => ({ ...doc, items: [...doc.items, direct] }));
      const answer = await send(itemRequest(item, session.memberId, true), DIRECT_TIMEOUT_MS);
      // The item as it is now: a tap on the same entry may have joined it meanwhile, on another page or after a look
      // at the map. Then it stays, and what is missing is sent.
      let joined = false;
      const settle = (state) =>
        change(session, (doc) => {
          const stored = doc.items.find((candidate) => candidate.id === item.id);
          if (!stored) return doc;
          joined = stored.leftAt !== item.leftAt || stored.stations !== item.stations;
          const gone = answer.refusal ? new Set() : replacedIds(doc.items, tap);
          if (!joined && !answer.unsent) gone.add(item.id);
          const next = without(doc, gone);
          return {
            ...next,
            items: next.items.map((candidate) =>
              candidate === stored ? { ...stored, directUntil: null, ...state } : candidate,
            ),
          };
        });
      if (answer.unsent) {
        settle({});
        return { ok: true, saved: true };
      }
      if (answer.refusal) {
        settle({ state: 'refused', refusal: answer.refusal });
        return { ok: false, refusal: answer.refusal };
      }
      if (active === session) session.onTransport(answer.transport);
      settle({
        entryId: positiveId(answer.transport.entryId) ?? item.entryId,
        answeredAt: answer.transport.serverTime,
      });
      if (joined) flush();
      return { ok: true };
    },

    flush,

    /** Another page changed the storage (`key` null: all of it). */
    storageChanged: (key) => {
      if (active && (key === null || key === active.key)) emit();
    },

    /** Drops a refused tap; taps that waited for it are sent. */
    discard: (id) => {
      if (!active) return;
      change(active, (doc) => without(doc, new Set([id])));
      flush();
    },

    /** Closes a notice. */
    dismiss: (id) => {
      if (!active) return;
      change(active, (doc) => ({
        ...doc,
        notices: doc.notices.filter((notice) => notice.id !== id),
      }));
    },
  };
};

export const transportQueue = createTransportQueue();

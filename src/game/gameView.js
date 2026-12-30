// The Game page's view of the server's member endpoints of game data model 2: /api/game-status,
// /api/game-requests, /api/game-jokers and /api/game-timetable. Everything here is derived from what the
// server already computed and filtered for the signed-in member; nothing is inferred about other participants.
// Membership (session, member, role and number) comes only from /api/game-status.

import createSyncSignal from '../common/util/syncSignal.js';

const gameRoles = new Set(['player', 'supporter', 'hunter', 'spectator']);

export const JOKER_TYPES = [
  'hunterPositions',
  'groupHunterPing',
  'hunterProximity',
  'break',
  'fakePing',
];
export const JOKER_REQUESTS = {
  hunterPositions: 'jokerHunterPositions',
  groupHunterPing: 'jokerGroupHunterPing',
  hunterProximity: 'jokerHunterProximity',
  break: 'jokerBreak',
  fakePing: 'jokerFakePing',
};
// Jokers with a duration: the inventory holds one item per duration (API 15).
export const TIMED_JOKER_TYPES = ['break', 'hunterProximity'];
export const HUNTER_PROXIMITY_PAUSED_REASONS = ['gameStopped', 'noController', 'ownGps'];
// Whose old location may make what the joker sees wrong: the holder's, some hunters', or both.
const HUNTER_PROXIMITY_OUTDATED = ['own', 'hunters', 'both'];
// All three uses draw from the same fake-ping inventory.
export const FAKE_USES = ['timetable', 'speedhunt', 'runningSpeedhunt'];
const OPEN_REQUEST_STATES = new Set(['pending', 'approved', 'executing']);
export const GAME_INVALIDATIONS = [
  'game-status',
  'game-requests',
  'game-jokers',
  'game-timetable',
  'game-transport',
];
export const SPEEDHUNT_HISTORY_INVALIDATION = 'game-speedhunt-history';
// The member's own pings that other groups received have something new (sentPingsStore.js reads them).
export const SENT_INVALIDATION = 'game-sent';
export const SPEEDHUNT_PINGS = ['speedhuntStaticPing', 'speedhuntLivePing'];
export const SPEEDHUNT_REQUESTS = [
  ...SPEEDHUNT_PINGS,
  'speedhuntStopLivePing',
  'speedhuntTerminate',
];
// The highest ping a speedhunt fake may name when speedhunts have no ping limit.
export const MAX_FAKE_PING_NUMBER = 1000;
// The server's GameTimetableService.FAKE_CUTOFF_SECONDS: a fake needs a ping more than this far ahead.
const FAKE_CUTOFF_MS = 15000;

export const positiveId = (value) => (Number.isSafeInteger(value) && value > 0 ? value : null);

/**
 * The account whose game data the store holds: every signed-in account except administrators, who operate
 * games and take part in none. Whether the account is a member is known only from /api/game-status.
 */
export const gameAccountKey = (user) =>
  user && !user.administrator && positiveId(user.id) ? String(user.id) : null;

/**
 * The signed-in member as /api/game-status names them ({ userId, gameSessionId, memberId, role, number }), or
 * null for administrators, accounts without membership and while the status is not known yet.
 */
export const gameMembership = (user, game) => {
  const status = game?.status;
  const key = gameAccountKey(user);
  if (!key || game?.key !== key || !status || !gameRoles.has(status.role)) return null;
  const gameSessionId = positiveId(status.gameSessionId);
  const memberId = positiveId(status.memberId);
  if (!gameSessionId || !memberId) return null;
  return {
    userId: user.id,
    gameSessionId,
    memberId,
    role: status.role,
    number: positiveId(status.number),
  };
};

/**
 * Whether it is settled if the account takes part in the game: at once for administrators, for everybody else with the
 * first answer of /api/game-status to this account.
 */
export const gameMembershipKnown = (user, game) => {
  const key = gameAccountKey(user);
  return !key || (game?.key === key && game.membership !== 'unknown');
};

export const selectGameMembership = (state) => gameMembership(state.session?.user, state.game);

/** The session's group names ({ player, supporter, hunter }) from the member's status; null without membership. */
export const selectGameGroups = (state) =>
  gameMembership(state.session?.user, state.game) ? (state.game.status.groups ?? null) : null;

/** What the open session lets this member draw ({ edit, shared }), from the status; null without membership. */
export const selectGameDrawings = (state) =>
  gameMembership(state.session?.user, state.game) ? (state.game.status.drawings ?? null) : null;

/** The member's identity (session, member and role), from a membership or a status; null without one. */
export const gameMemberKey = (value) =>
  positiveId(value?.gameSessionId) && positiveId(value?.memberId) && gameRoles.has(value?.role)
    ? JSON.stringify([value.gameSessionId, value.memberId, value.role])
    : null;

export const holdsJokers = (role) => role === 'player' || role === 'supporter';

/** Players and supporters read their own jokers; hunters read the speedhunt jokers of their shared pool. */
export const readsJokers = (role) => holdsJokers(role) || role === 'hunter';

const count = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);

const inventoryCounts = (item) => ({
  granted: count(item?.granted),
  used: count(item?.used),
  reserved: count(item?.reserved),
  available: count(item?.available),
  overAllocated: count(item?.overAllocated),
});

const durationSecondsOf = (value) =>
  Number.isSafeInteger(value) && value > 0 && value <= 86400 ? value : null;

/**
 * How a joker duration is written, as a text key with its values (rendered by gameText.durationLabel):
 * a multiple of 60 s is whole minutes (1200 gives "20 min"), under a minute is seconds ("45 s"), anything
 * else is "m:ss min" (90 gives "1:30 min"). Null for no valid duration.
 */
export const jokerDurationText = (seconds) => {
  const value = durationSecondsOf(seconds);
  if (value === null) return null;
  if (value < 60) return { key: 'gameDurationSeconds', values: { seconds: value } };
  if (value % 60 === 0) return { key: 'gameDurationMinutes', values: { minutes: value / 60 } };
  return {
    key: 'gameDurationMinSec',
    values: { time: `${Math.floor(value / 60)}:${pad(value % 60)}` },
  };
};

/** The hunters' shared pool of speedhunt jokers, or null when it was not read. */
export const speedhuntPoolView = (jokers) => {
  const item = (Array.isArray(jokers?.inventories) ? jokers.inventories : []).find(
    (inventory) => inventory?.type === 'speedhunt',
  );
  return item ? inventoryCounts(item) : null;
};

const gameSync = createSyncSignal();
/** Ask game listeners to refresh, optionally naming the resources invalidated by the socket. */
export const requestGameSync = (resources) => gameSync.request(resources);
export const listenGameSync = gameSync.listen;

export const isGameInvalidation = (resources) =>
  Array.isArray(resources) &&
  resources.some(
    (resource) =>
      GAME_INVALIDATIONS.includes(resource) ||
      resource === SPEEDHUNT_HISTORY_INVALIDATION ||
      resource === SENT_INVALIDATION,
  );

const parseTime = (value) => {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isFinite(time) ? time : null;
};

/**
 * How far the server's clock is ahead of this device's, from an answer's serverTime and when it was asked for and
 * received: `{ offsetMs, errorMs }`. The server answered somewhere in between, so the middle is wrong by half of that
 * time at most. The clock `known` from an earlier answer stays if it is more exact and this one does not contradict
 * it: an answer that took a minute in a tunnel says little about the time.
 */
export const serverClock = (serverTime, sentAt, receivedAt, known = null) => {
  const time = parseTime(serverTime);
  if (time === null) return known ?? { offsetMs: 0, errorMs: Infinity };
  const errorMs = Math.max(0, receivedAt - sentAt) / 2;
  const offsetMs = Math.round(time - receivedAt + errorMs);
  const agrees =
    known !== null && Math.abs(offsetMs - known.offsetMs) <= errorMs + known.errorMs + 1;
  return agrees && known.errorMs < errorMs ? known : { offsetMs, errorMs };
};

export const serverNow = (offsetMs, now = Date.now()) =>
  now + (Number.isFinite(offsetMs) ? offsetMs : 0);

/** Milliseconds until an absolute deadline in server time, never below zero; null without a deadline. */
export const remainingMs = (deadline, offsetMs, now = Date.now()) => {
  const time = parseTime(deadline);
  return time === null ? null : Math.max(0, time - serverNow(offsetMs, now));
};

/** An absolute time of day on this device, e.g. 14:30 (or 14:30:05 with seconds). */
export const formatClock = (value, seconds = false) => {
  const time = parseTime(value);
  if (time === null) return '';
  return new Date(time).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    ...(seconds ? { second: '2-digit' } : {}),
  });
};

export const formatDate = (value) =>
  new Date(value).toLocaleDateString(undefined, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

/** A time of day, with the date when it is not today's; empty without a time. */
export const formatDayClock = (value, now = Date.now()) => {
  const clock = formatClock(value);
  if (!clock) return '';
  const date = formatDate(value);
  return date === formatDate(now) ? clock : `${date} ${clock}`;
};

/** Fills `{name}` placeholders of a translated text. */
export const fillText = (text, values = {}) =>
  Object.entries(values).reduce(
    (result, [name, value]) => result.replaceAll(`{${name}}`, String(value)),
    String(text ?? ''),
  );

const pad = (value) => String(value).padStart(2, '0');

export const formatCountdown = (milliseconds) => {
  const total = Math.max(0, Math.ceil((milliseconds || 0) / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
};

/**
 * The member's own break: none, active until its deadline, or ending once the deadline has passed while
 * the status read last has not reported its end yet (for example while the game is stopped).
 */
export const breakView = (published, offsetMs, now = Date.now()) => {
  if (!published || published.active !== true) return { state: 'none' };
  const endsAt = parseTime(published.endsAt);
  const startedAt = parseTime(published.startedAt) === null ? null : published.startedAt;
  if (endsAt === null) return { state: 'active', startedAt, endsAt: null, remainingMs: null };
  const left = endsAt - serverNow(offsetMs, now);
  return left > 0
    ? { state: 'active', startedAt, endsAt: published.endsAt, remainingMs: left }
    : { state: 'ending', startedAt, endsAt: published.endsAt, remainingMs: 0 };
};

/**
 * disconnected (no live connection), loading, error, stopped or running: the game state, never whether a Tool
 * is connected right now.
 */
export const connectionState = ({ socket, loaded, error, running }) => {
  if (socket === false) return 'disconnected';
  if (!loaded) return error ? 'error' : 'loading';
  return running ? 'running' : 'stopped';
};

/**
 * The member's jokers per type; types without an inventory count as zero. A timed joker (break, hunter
 * proximity) comes as one item per duration: its counts are the totals over all durations and `durations`
 * lists the items with a duration, shortest first (the item without a duration is an empty placeholder).
 */
export const inventoryByType = (jokers) => {
  const result = Object.fromEntries(JOKER_TYPES.map((type) => [type, inventoryCounts(null)]));
  for (const type of TIMED_JOKER_TYPES) result[type].durations = [];
  for (const item of Array.isArray(jokers?.inventories) ? jokers.inventories : []) {
    if (!result[item?.type]) continue;
    if (!TIMED_JOKER_TYPES.includes(item.type)) {
      result[item.type] = inventoryCounts(item);
      continue;
    }
    const counts = inventoryCounts(item);
    const target = result[item.type];
    for (const name of Object.keys(counts)) target[name] += counts[name];
    const durationSeconds = durationSecondsOf(item.durationSeconds);
    if (durationSeconds !== null) {
      const same = target.durations.find((entry) => entry.durationSeconds === durationSeconds);
      if (same) {
        for (const name of Object.keys(counts)) same[name] += counts[name];
      } else {
        target.durations.push({ durationSeconds, ...counts });
      }
    }
  }
  for (const type of TIMED_JOKER_TYPES) {
    result[type].durations.sort((a, b) => a.durationSeconds - b.durationSeconds);
  }
  return result;
};

/** The jokers the member was ever given: a type they never held has nothing to show. */
export const heldJokerTypes = (inventory) =>
  JOKER_TYPES.filter((type) => {
    const { available, reserved, used } = inventory[type];
    return available + reserved + used > 0;
  });

/** The durations (seconds, shortest first) of a timed joker with at least one available joker. */
export const availableDurations = (item) =>
  (Array.isArray(item?.durations) ? item.durations : [])
    .filter((entry) => entry.available > 0)
    .map((entry) => entry.durationSeconds);

/**
 * The duration a choice shows and uses: the selection while it is still among the choices (the jokers can
 * change while a dialog is open), else the first choice; null without choices.
 */
export const effectiveDuration = (choices, selected) =>
  choices.includes(selected) ? selected : (choices[0] ?? null);

/**
 * The duration a joker request names: the effective choice when the member holds several durations with
 * available jokers, nothing when only one is possible (the server uses it) or none (no duration to send).
 */
export const requestedDuration = (choices, selected) =>
  choices.length > 1 ? effectiveDuration(choices, selected) : null;

/** The request that starts the hunter proximity joker now; `durationSeconds` only when the member chose one. */
export const hunterProximityRequest = (durationSeconds = null) => {
  const duration = durationSecondsOf(durationSeconds);
  return duration === null
    ? { type: JOKER_REQUESTS.hunterProximity }
    : { type: JOKER_REQUESTS.hunterProximity, parameters: { durationSeconds: duration } };
};

const hunterProximityEntry = (published, offsetMs, now) => {
  const endsAt = parseTime(published.endsAt);
  const startedAt = parseTime(published.startedAt) === null ? null : published.startedAt;
  // Only an explicit true counts as watching; anything else is paused.
  const watching = published.watching === true;
  const huntersInside =
    Number.isSafeInteger(published.huntersInside) && published.huntersInside >= 0
      ? published.huntersInside
      : null;
  const base = {
    startedAt,
    radiusMeters: positiveId(published.radiusMeters),
    // How many hunters are inside the alert radius, and since when (only while the count is above zero).
    huntersInside,
    huntersInsideSince:
      huntersInside > 0 && parseTime(published.huntersInsideSince) !== null
        ? published.huntersInsideSince
        : null,
    watching,
    pausedReason:
      !watching && HUNTER_PROXIMITY_PAUSED_REASONS.includes(published.pausedReason)
        ? published.pausedReason
        : null,
    outdated: HUNTER_PROXIMITY_OUTDATED.includes(published.outdated) ? published.outdated : null,
  };
  if (endsAt === null) return { state: 'active', ...base, endsAt: null, remainingMs: null };
  const left = endsAt - serverNow(offsetMs, now);
  return left > 0
    ? { state: 'active', ...base, endsAt: published.endsAt, remainingMs: left }
    : { state: 'ending', ...base, endsAt: published.endsAt, remainingMs: 0 };
};

/**
 * The member's own hunter proximity joker (PlayerView.hunterProximity): none, active until its deadline with
 * its alert radius and whether it is watching (else why it is paused), or ending once the deadline has passed
 * while the status read last has not reported its end yet.
 */
export const hunterProximityView = (published, offsetMs, now = Date.now()) =>
  !published || published.active !== true
    ? { state: 'none' }
    : hunterProximityEntry(published, offsetMs, now);

/**
 * A spectator's list (SpectatorView.hunterProximity): one entry per active joker, with the holder's member id
 * (an entry without a deadline is kept, without an end time).
 */
export const hunterProximityListView = (published, offsetMs, now = Date.now()) =>
  (Array.isArray(published) ? published : [])
    .filter((item) => item && positiveId(item.memberId))
    .map((item) => ({
      memberId: item.memberId,
      ...hunterProximityEntry(item, offsetMs, now),
    }));

const finite = (value) => (Number.isFinite(value) ? value : null);

/**
 * The run token of each own armed fake on a running speedhunt, by reservation: /api/game-jokers does not name
 * it, the member's status (`fakes`) does.
 */
export const ownFakeRunTokens = (status) =>
  new Map(
    (Array.isArray(status?.fakes) ? status.fakes : [])
      .filter(
        (item) =>
          positiveId(item?.reservationId) &&
          typeof item.runToken === 'string' &&
          /^[a-f0-9]{32}$/.test(item.runToken),
      )
      .map((item) => [item.reservationId, item.runToken]),
  );

/**
 * One reservation of the member: held by an open request, an armed fake or planned break (with its plan) or a
 * speedhunt fake bound to a speedhunt (used). An armed plan or one held by a cancellable request can be
 * cancelled.
 */
const reservationView = (reservation, cancellableRequestIds, runTokens = new Map()) => {
  const fake = reservation?.fake && typeof reservation.fake === 'object' ? reservation.fake : {};
  const plannedBreak =
    reservation?.plannedBreak && typeof reservation.plannedBreak === 'object'
      ? reservation.plannedBreak
      : {};
  let kind = 'held';
  if (fake.bound === true) kind = 'bound';
  else if (reservation?.armed) kind = 'armed';
  const scheduledAt = parseTime(fake.scheduledAt) !== null ? fake.scheduledAt : null;
  // A planned break: a break joker armed for a later start (the break row owns the plan).
  const startsAt =
    reservation?.type === 'break' && parseTime(plannedBreak.startsAt) !== null
      ? plannedBreak.startsAt
      : null;
  const use = FAKE_USES.includes(reservation?.use) ? reservation.use : null;
  const cancellable =
    kind === 'armed' ||
    (kind === 'held' &&
      Boolean(use || startsAt) &&
      cancellableRequestIds.has(reservation?.requestId));
  return {
    id: reservation?.id,
    reservationId: reservation?.id,
    type: reservation?.type,
    use: reservation?.type === 'fakePing' ? use : null,
    kind,
    requestId: reservation?.requestId ?? null,
    entryId: Number.isSafeInteger(fake.entryId) ? fake.entryId : null,
    scheduledAt,
    startsAt,
    pingNumber: Number.isSafeInteger(fake.pingNumber) ? fake.pingNumber : null,
    runToken: runTokens.get(reservation?.id) ?? null,
    // A planned break's own length (API 16: an operator may change it; the reservation keeps its joker's).
    durationSeconds:
      startsAt !== null && durationSecondsOf(plannedBreak.durationSeconds) !== null
        ? durationSecondsOf(plannedBreak.durationSeconds)
        : durationSecondsOf(reservation?.durationSeconds),
    latitude: finite(fake.latitude),
    longitude: finite(fake.longitude),
    cancellable,
  };
};

const reservationOrder = { armed: 0, held: 1, bound: 2 };

export const reservationsView = (
  jokers,
  cancellableRequestIds = new Set(),
  runTokens = new Map(),
) =>
  (Array.isArray(jokers?.reservations) ? jokers.reservations : [])
    .filter((item) => item && Number.isSafeInteger(item.id) && JOKER_TYPES.includes(item.type))
    .map((item) => reservationView(item, cancellableRequestIds, runTokens))
    .sort(
      (a, b) =>
        reservationOrder[a.kind] - reservationOrder[b.kind] ||
        (parseTime(a.scheduledAt ?? a.startsAt) ?? Infinity) -
          (parseTime(b.scheduledAt ?? b.startsAt) ?? Infinity) ||
        b.id - a.id,
    );

/** The state shown for a request: waiting, awaitingApproval, approved, executing or its outcome. */
export const requestState = (request) =>
  request?.status === 'pending' && request.approvalRequired ? 'awaitingApproval' : request?.status;

export const isOpenRequest = (request) => OPEN_REQUEST_STATES.has(request?.status);

/**
 * The requester may try to cancel any open request. The server decides for one in progress: it allows it
 * only when no Tool carries it out any more (no active lease, or a newer one) and answers 409 otherwise.
 */
export const canCancelRequest = (request, memberId) =>
  Boolean(request) &&
  positiveId(memberId) !== null &&
  request.requesterMemberId === memberId &&
  isOpenRequest(request);

export const sortedRequests = (requests) =>
  (Array.isArray(requests) ? requests : [])
    .filter((item) => item && Number.isSafeInteger(item.id))
    .sort((a, b) => b.id - a.id);

const usable = Object.freeze({ enabled: true, reason: null });

/**
 * Whether each use of a fake-ping joker is possible now, or why not: a timetable ping needs an upcoming
 * ping that can carry a fake, and a participant has at most one fake waiting for the next speedhunt.
 */
export const runningFakeChoice = (status) => {
  const choice = status?.runningFake;
  return choice &&
    typeof choice.runToken === 'string' &&
    /^[a-f0-9]{32}$/.test(choice.runToken) &&
    Number.isSafeInteger(choice.firstPing) &&
    Number.isSafeInteger(choice.lastPing) &&
    choice.firstPing > 1 &&
    choice.firstPing <= choice.lastPing &&
    choice.lastPing <= MAX_FAKE_PING_NUMBER
    ? choice
    : null;
};

/** Keep a picker on the run it opened with while using that run's latest available slots. */
export const selectedRunningFakeChoice = (runToken, status) => {
  const running = runningFakeChoice(status);
  return running?.runToken === runToken ? running : null;
};

export const fakeUseAvailability = ({ pings = [], reservations = [], running = null } = {}) => ({
  timetable: pings.some((item) => item.fakeAllowed && item.upcoming)
    ? usable
    : { enabled: false, reason: 'noPing' },
  speedhunt: reservations.some(
    (item) => item.type === 'fakePing' && item.use === 'speedhunt' && item.kind === 'armed',
  )
    ? { enabled: false, reason: 'planned' }
    : usable,
  runningSpeedhunt: !running
    ? { enabled: false, reason: 'noRunningHunt' }
    : reservations.some(
          (item) =>
            item.use === 'runningSpeedhunt' &&
            item.kind === 'armed' &&
            item.runToken === running.runToken,
        )
      ? { enabled: false, reason: 'runningFakePlanned' }
      : usable,
});

/**
 * Whether the member can use a joker now, or why not. The server checks everything again; these reasons
 * only avoid requests that would certainly be refused, and none of them depends on whom a speedhunt
 * targets (every participant sees the same speedhunt status). A fake-ping joker also tells which of its
 * uses are possible (`uses`).
 */
export const jokerAvailability = (
  type,
  {
    inventory,
    requests,
    status,
    running,
    offsetMs,
    now = Date.now(),
    pings = [],
    reservations = [],
    caught = false,
  },
) => {
  if (!running) return { enabled: false, reason: 'stopped' };
  if (requests.some((item) => item.type === JOKER_REQUESTS[type] && isOpenRequest(item))) {
    return { enabled: false, reason: 'open' };
  }
  if (!inventory[type]?.available) return { enabled: false, reason: 'none' };
  // Whoever is out of the game uses none of their jokers.
  if (caught) return { enabled: false, reason: 'caught' };
  if (type === 'hunterProximity') {
    if (hunterProximityView(status?.hunterProximity, offsetMs, now).state === 'active') {
      return { enabled: false, reason: 'hunterProximityActive' };
    }
    return { enabled: true, reason: null };
  }
  if (type === 'fakePing') {
    const uses = fakeUseAvailability({ pings, reservations, running: runningFakeChoice(status) });
    if (!Object.values(uses).some((use) => use.enabled)) {
      return { enabled: false, reason: 'noFakeUse', uses };
    }
    return { enabled: true, reason: null, uses };
  }
  if (type === 'break') {
    // A break can always be planned for later; only one that starts now waits for the own break to end and
    // for no speedhunt to run (every participant gets the same answer).
    let nowAvailability = usable;
    if (breakView(status?.break, offsetMs, now).state === 'active') {
      nowAvailability = { enabled: false, reason: 'onBreak' };
    } else if (status?.speedhunt?.active) {
      nowAvailability = { enabled: false, reason: 'speedhunt' };
    }
    return { enabled: true, reason: null, now: nowAvailability };
  }
  return { enabled: true, reason: null };
};

/** The catch roster for the signed-in player or supporter. */
export const participantOverviewView = (status) =>
  (Array.isArray(status?.participantOverview) ? status.participantOverview : [])
    .filter(
      (item) =>
        positiveId(item?.memberId) &&
        typeof item.name === 'string' &&
        holdsJokers(item.role) &&
        typeof item.caught === 'boolean',
    )
    .sort(
      (a, b) =>
        Number(a.caught) - Number(b.caught) ||
        a.name.localeCompare(b.name) ||
        a.memberId - b.memberId,
    );

/** The hunters' and spectators' roster, with each participant's speedhunt and break state. */
export const participantsView = (status, offsetMs, now = Date.now()) =>
  (Array.isArray(status?.participants) ? status.participants : [])
    .filter((item) => item && positiveId(item.memberId))
    .map((item) => {
      const speedhunt = item.speedhunt && typeof item.speedhunt === 'object' ? item.speedhunt : {};
      return {
        memberId: item.memberId,
        name: typeof item.name === 'string' && item.name ? item.name : `#${item.memberId}`,
        role: item.role,
        number: positiveId(item.number),
        caught: item.caught === true,
        speedhunt: {
          running: speedhunt.running === true,
          pings: Number.isSafeInteger(speedhunt.pings) ? speedhunt.pings : 0,
          pingHistory: speedhunt.pingHistory,
          startsRun: speedhunt.startsRun === true,
          live: speedhunt.live === true,
          liveUntil: typeof speedhunt.liveUntil === 'string' ? speedhunt.liveUntil : null,
          revision: Number.isSafeInteger(speedhunt.revision) ? speedhunt.revision : null,
        },
        break: breakView(item.break, offsetMs, now),
      };
    })
    .sort(
      (a, b) =>
        Number(a.caught) - Number(b.caught) ||
        a.name.localeCompare(b.name) ||
        a.memberId - b.memberId,
    );

export const fixedLiveMinutes = (limits) => {
  const minutes = limits?.fixedLiveMinutes;
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
};

/**
 * Which shared speedhunt actions a hunter can request for a participant, mirroring the Tool's checks;
 * the Tool and the server decide.
 */
export const speedhuntActions = (
  participant,
  { requests, running, lastSpeedhuntMemberId, limits, pool = null },
) => {
  const open = requests.some(
    (item) =>
      item.targetMemberId === participant.memberId &&
      SPEEDHUNT_REQUESTS.includes(item.type) &&
      isOpenRequest(item),
  );
  const blocked = !running || participant.caught || open || participant.speedhunt.revision === null;
  const ping = !blocked && participant.break.state !== 'active' && !participant.speedhunt.live;
  // A ping that starts a speedhunt needs a joker of the hunters' pool; the server reserves it.
  const noJoker = participant.speedhunt.startsRun && pool !== null && pool.available <= 0;
  let reason = null;
  if (!running) reason = 'stopped';
  else if (participant.caught) reason = 'caught';
  else if (open) reason = 'open';
  else if (participant.break.state === 'active') reason = 'onBreak';
  else if (noJoker && !participant.speedhunt.live) reason = 'noSpeedhuntJoker';
  const repeat =
    participant.speedhunt.startsRun &&
    participant.memberId === lastSpeedhuntMemberId &&
    limits?.allowConsecutiveSpeedhunts === false;
  const allowsPing = (type) =>
    ping &&
    !noJoker &&
    (!repeat || (limits.limitEnforcement !== 'block' && limits.requestApprovals?.[type] === true));
  return {
    speedhuntStaticPing: allowsPing('speedhuntStaticPing'),
    speedhuntLivePing: allowsPing('speedhuntLivePing') && fixedLiveMinutes(limits) !== null,
    reason,
    repeat,
  };
};

const PING_STATES = new Set(['scheduled', 'sent', 'skipped', 'failed']);

export const timetableSlotsView = (slots, offsetMs, now = Date.now()) => {
  const current = serverNow(offsetMs, now);
  const times = new Set(
    (Array.isArray(slots) ? slots : []).map((item) => parseTime(item?.scheduledAt)),
  );
  times.delete(null);
  return [...times]
    .sort((a, b) => a - b)
    .map((time) => ({
      scheduledAt: new Date(time).toISOString(),
      upcoming: time > current,
      remainingMs: Math.max(0, time - current),
    }));
};

/**
 * Whether a fake can still be planned on a timetable ping at `now`: the server refuses a fake on a ping
 * less than FAKE_CUTOFF_MS ahead, so its `fakeAllowed` (true when it was read) ages with the clock.
 */
export const fakeStillAllowed = (ping, offsetMs, now = Date.now()) => {
  const scheduled = parseTime(ping?.scheduledAt);
  return (
    ping?.fakeAllowed === true &&
    scheduled !== null &&
    scheduled - serverNow(offsetMs, now) > FAKE_CUTOFF_MS
  );
};

/**
 * The timetable pings a member sees, with the state to show: scheduled, sent, skipped or failed as the
 * server reports them; a participant's break or caught state can mark a ping as protected or out. The server
 * sends a ping at its time while the game runs and the timetable's execution is on (`timetableRunning`); a
 * ping whose time has passed and that is still scheduled is due (being sent), stopped (it waits for the game),
 * notRunning (the game runs, the timetable's execution is off) or offline (this page lost its connection, so
 * what it shows may be outdated).
 */
export const timetableView = (
  pings,
  {
    participants = [],
    offsetMs,
    now = Date.now(),
    running,
    timetableRunning,
    connected = true,
  } = {},
) => {
  const byMember = new Map(participants.map((item) => [item.memberId, item]));
  const current = serverNow(offsetMs, now);
  return (Array.isArray(pings) ? pings : [])
    .filter(
      (item) =>
        item &&
        Number.isSafeInteger(item.entryId) &&
        parseTime(item.scheduledAt) !== null &&
        PING_STATES.has(item.state),
    )
    .map((item) => {
      const scheduled = parseTime(item.scheduledAt);
      const participant = byMember.get(item.memberId);
      let state = item.state;
      if (state === 'scheduled') {
        const pause = participant?.break;
        const breakEnds = pause?.endsAt ? parseTime(pause.endsAt) : null;
        // Pings from the start of the break (or from now, when its start is unknown) to its end.
        const breakStarts = pause?.startedAt ? parseTime(pause.startedAt) : current;
        if (participant?.caught) state = 'out';
        else if (
          pause?.state === 'active' &&
          breakEnds !== null &&
          scheduled >= breakStarts &&
          scheduled < breakEnds
        ) {
          state = 'protected';
        } else if (scheduled <= current) {
          if (!connected) state = 'offline';
          else if (!running) state = 'stopped';
          else state = timetableRunning ? 'due' : 'notRunning';
        }
      }
      return {
        entryId: item.entryId,
        scheduledAt: item.scheduledAt,
        memberId: item.memberId,
        name: participant?.name ?? null,
        role: participant?.role ?? null,
        number: participant?.number ?? null,
        state,
        upcoming: scheduled > current,
        remainingMs: Math.max(0, scheduled - current),
        // The server refuses a fake on a ping inside the owner's break or less than 15 s ahead.
        fakeAllowed: state !== 'protected' && fakeStillAllowed(item, offsetMs, now),
      };
    })
    .sort((a, b) => parseTime(a.scheduledAt) - parseTime(b.scheduledAt) || a.entryId - b.entryId);
};

/**
 * The member's planned breaks, earliest first: the planned and waiting breaks of their status (cancellable
 * through their reservation until they start; due once their start has passed or they wait, when the break
 * begins as soon as possible) and the breaks for later that an open request still holds.
 */
export const plannedBreaksView = (
  status,
  requests,
  offsetMs,
  now = Date.now(),
  cancellableRequestIds = new Set(),
) => {
  const current = serverNow(offsetMs, now);
  const view = (item) => ({
    ...item,
    due: item.state === 'waiting' || parseTime(item.startsAt) <= current,
    remainingMs: remainingMs(item.startsAt, offsetMs, now),
  });
  const planned = (Array.isArray(status?.plannedBreaks) ? status.plannedBreaks : [])
    .filter(
      (item) =>
        positiveId(item?.breakId) &&
        parseTime(item.startsAt) !== null &&
        (item.state === 'planned' || item.state === 'waiting'),
    )
    .map((item) =>
      view({
        id: `break:${item.breakId}`,
        kind: 'armed',
        state: item.state,
        reservationId: positiveId(item.reservationId),
        requestId: null,
        durationSeconds: durationSecondsOf(item.durationSeconds),
        startsAt: item.startsAt,
        cancellable: positiveId(item.reservationId) !== null,
      }),
    );
  const held = (Array.isArray(requests) ? requests : [])
    .filter(
      (item) =>
        item?.type === JOKER_REQUESTS.break &&
        isOpenRequest(item) &&
        positiveId(item.id) &&
        parseTime(item.parameters?.startsAt) !== null,
    )
    .map((item) =>
      view({
        id: `request:${item.id}`,
        kind: 'held',
        state: 'requested',
        reservationId: null,
        requestId: item.id,
        durationSeconds: durationSecondsOf(item.parameters.durationSeconds),
        startsAt: item.parameters.startsAt,
        cancellable: cancellableRequestIds.has(item.id),
      }),
    );
  return [...planned, ...held].sort((a, b) => parseTime(a.startsAt) - parseTime(b.startsAt));
};

/**
 * The reservations with the plans of their breaks: a break for later that an open request still holds has its
 * start only in the request, and a planned one is due once its start has passed.
 */
export const withPlannedBreaks = (reservations, plannedBreaks) =>
  reservations.map((item) => {
    const plan =
      item.type === 'break' &&
      plannedBreaks.find((entry) =>
        entry.reservationId === null
          ? entry.requestId !== null && entry.requestId === item.requestId
          : entry.reservationId === item.reservationId,
      );
    return plan
      ? {
          ...item,
          startsAt: plan.startsAt,
          due: plan.due,
          durationSeconds: plan.durationSeconds ?? item.durationSeconds,
          cancellable: item.cancellable || plan.cancellable,
        }
      : item;
  });

/** A device-local date and time as a datetime-local input shows it, e.g. 2026-11-09T14:30. */
export const localDateTimeInput = (milliseconds) => {
  const date = new Date(milliseconds);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
};

/**
 * The request for a break now, or planned from a datetime-local value (any time; a passed one starts now).
 * `durationSeconds` is sent only when given (the member chose one of several durations).
 */
export const breakRequest = ({ when, time, durationSeconds = null }) => {
  const duration = durationSecondsOf(durationSeconds);
  const length = duration === null ? {} : { durationSeconds: duration };
  const request = (parameters) =>
    Object.keys(parameters).length
      ? { type: JOKER_REQUESTS.break, parameters }
      : { type: JOKER_REQUESTS.break };
  if (when === 'now') return request(length);
  if (when !== 'later' || typeof time !== 'string' || !time) return null;
  const start = new Date(time);
  if (!Number.isFinite(start.getTime())) return null;
  return request({ startsAt: start.toISOString(), ...length });
};

/** The ping numbers a speedhunt fake may name: 1 to the session's pings per speedhunt. */
export const fakePingNumbers = (pingsPerSpeedhunt) =>
  Number.isSafeInteger(pingsPerSpeedhunt) && pingsPerSpeedhunt > 0
    ? Array.from(
        { length: Math.min(pingsPerSpeedhunt, MAX_FAKE_PING_NUMBER) },
        (_, index) => index + 1,
      )
    : null;

export const validCoordinate = (latitude, longitude) =>
  Number.isFinite(latitude) &&
  Number.isFinite(longitude) &&
  Math.abs(latitude) <= 90 &&
  Math.abs(longitude) <= 180;

/** The request that plans a fake: on a timetable ping (entryId) or a speedhunt ping (pingNumber). */
export const fakeRequest = ({ kind, entryId, pingNumber, running, latitude, longitude }) => {
  if (!validCoordinate(latitude, longitude)) return null;
  const position = {
    latitude: Math.round(latitude * 1e6) / 1e6,
    longitude: Math.round(longitude * 1e6) / 1e6,
  };
  if (kind === 'timetable' && Number.isSafeInteger(entryId) && entryId > 0) {
    return { type: JOKER_REQUESTS.fakePing, parameters: { entryId, ...position } };
  }
  if (
    kind === 'speedhunt' &&
    Number.isSafeInteger(pingNumber) &&
    pingNumber >= 1 &&
    pingNumber <= MAX_FAKE_PING_NUMBER
  ) {
    return { type: JOKER_REQUESTS.fakePing, parameters: { pingNumber, ...position } };
  }
  if (
    kind === 'runningSpeedhunt' &&
    runningFakeChoice({ runningFake: running }) &&
    Number.isSafeInteger(pingNumber) &&
    pingNumber >= running.firstPing &&
    pingNumber <= running.lastPing
  ) {
    return {
      type: JOKER_REQUESTS.fakePing,
      parameters: { runToken: running.runToken, pingNumber, ...position },
    };
  }
  return null;
};

/** Light validation of the member endpoints' answers before they reach the store. */
export const validGameStatus = (value) =>
  Boolean(
    value &&
    typeof value === 'object' &&
    positiveId(value.gameSessionId) &&
    positiveId(value.memberId) &&
    gameRoles.has(value.role) &&
    typeof value.hash === 'string' &&
    /^[0-9a-f]{32}$/.test(value.hash) &&
    typeof value.running === 'boolean' &&
    typeof value.timetableRunning === 'boolean' &&
    parseTime(value.serverTime) !== null &&
    value.status &&
    typeof value.status === 'object',
  );

export const validGameJokers = (value) =>
  Boolean(
    value &&
    typeof value === 'object' &&
    Array.isArray(value.inventories) &&
    Array.isArray(value.reservations),
  );

// The Game page's "Now" panel (game-status-panel-plan.md §3 and §6): one row per state that is active right now
// for the signed-in member, from their computed status (/api/game-status) and the details in the game store. Rows
// carry text keys and values; nowText renders them. Players and supporters see only what the server projected for
// them, which never names a speedhunt's target.

import { capitalized, groupPlural, listText, liveShareReason, nameWithGroup } from './gameText.js';
import {
  SPEEDHUNT_REQUESTS,
  breakView,
  formatClock,
  formatCountdown,
  holdsJokers,
  hunterProximityListView,
  hunterProximityView,
  participantOverviewView,
  participantsView,
  plannedBreaksView,
  positiveId,
  remainingMs,
  requestState,
  reservationsView,
  serverNow,
  sortedRequests,
  speedhuntPoolView,
  timetableSlotsView,
  timetableView,
} from './gameView.js';
import {
  TIME_WARNING_SECONDS,
  amountText,
  transportTypeKey,
  transportView,
} from './transportView.js';
import { validProximityCircle } from '../main/gameProximity.js';

/** Rows shown before "N more". */
export const NOW_ROW_LIMIT = 5;
/** PD4: a one-off hunter relay stays a row for this long after its delivery. */
export const RELAY_ROW_MS = 10 * 60 * 1000;
/** More participants on break than this collapse into one hunter row. */
export const BREAK_ROW_LIMIT = 3;

// grey: caught; red: positions reach hunters, or hunters are inside the hunter proximity radius; orange: countdown to a consequence; green: protection; blue: info.
const SEVERITY_ORDER = { grey: 0, red: 1, orange: 2, green: 3, blue: 4 };
const AUDIENCES = ['hunters', 'players', 'supporters'];
// The role whose group an audience is.
const AUDIENCE_ROLES = { hunters: 'hunter', players: 'player', supporters: 'supporter' };
// How many members of a role, without a group name: one and many.
const COUNT_KEYS = {
  player: ['gameNowPlayersOne', 'gameNowPlayers'],
  supporter: ['gameNowSupportersOne', 'gameNowSupporters'],
};
const OWN_LIVE_SOURCES = new Set(['manual', 'geofence']);
const CLOSE_PHASES = new Set(['close', 'paused', 'overdue']);
const PHASES = new Set([...CLOSE_PHASES, 'separating']);
const LOCATIONS = new Set(['stale', 'missing']);
const OPEN_SPEEDHUNT_STATES = new Set(['awaitingApproval', 'executing']);

const validTime = (value) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
const timeOf = (value) => (value === null ? Infinity : Date.parse(value));
const nonBlank = (value) => (typeof value === 'string' && value.trim() ? value : null);
const list = (value) => (Array.isArray(value) ? value : []);

// A text part: a key with values, or one value alone. Values are plain or tagged: { clock } (a time of day),
// { member, role, number } (a name, with its group and number where names may repeat), { audiences },
// { roleCount, count } (how many of a role's group), { liveReason }, { amount } (of a limit) and { text } (a key).
const part = (key, values = {}) => ({ key, values });
const valuePart = (value) => ({ value });
const clock = (time) => ({ clock: time });
const until = (time) => (time ? part('gameNowUntil', { time: clock(time) }) : null);

const row = ({ id, severity, icon, title, detail = [], deadline = null }) => ({
  id,
  severity,
  icon,
  title,
  detail: detail.filter(Boolean),
  deadline,
});

/** The audiences a live ping reaches, in the server's order; unknown values are dropped. */
export const audiencesView = (value) =>
  AUDIENCES.filter((audience) => list(value).includes(audience));

/**
 * Live tracking is one stream per audience, so the server lists a member's streams one by one. Streams of one
 * member that share source, deadline and reason (and a penalty's type) are one row: the first keeps its place and
 * gets the audiences of all of them.
 */
const mergeStreams = (entries) => {
  const merged = new Map();
  for (const entry of entries) {
    const key = JSON.stringify([
      entry.memberId,
      entry.source,
      entry.endsAt,
      entry.reason,
      entry.penaltyType,
    ]);
    const first = merged.get(key);
    if (!first) {
      merged.set(key, { ...entry });
    } else if (entry.audiences) {
      first.audiences = audiencesView([...first.audiences, ...entry.audiences]);
    }
  }
  return [...merged.values()];
};

/**
 * The live shares of a hunter's or spectator's status (a spectator's entries name the audiences they reach), a
 * member's streams with the same source, deadline and reason merged. An entry whose deadline has passed stays
 * until the next status read ends it.
 */
export const liveSharesView = (status) =>
  mergeStreams(
    list(status?.liveShares)
      .filter(
        (share) =>
          positiveId(share?.memberId) &&
          nonBlank(share.name) &&
          (share.endsAt == null || validTime(share.endsAt)),
      )
      .map((share) => ({
        memberId: share.memberId,
        name: share.name,
        endsAt: share.endsAt ?? null,
        source: share.source,
        reason: nonBlank(share.reason),
        audiences: audiencesView(share.audiences),
        ...(share.source === 'penalty' ? { penaltyType: share.penaltyType ?? null } : {}),
      })),
  );

/** A monitoring row (own or a spectator's entry): outside since / live ping at, and stale or missing GPS. */
const monitoringView = (value) => {
  if (!value || typeof value !== 'object') return null;
  const outsideSince = validTime(value.outsideSince);
  const location = LOCATIONS.has(value.location) ? value.location : null;
  if (!outsideSince && !location) return null;
  return {
    outsideSince,
    liveAt: outsideSince ? validTime(value.liveAt) : null,
    location,
    // A missing one can have a time too: of a location from before the game, maybe from another day.
    lastFixAt: location === 'stale' ? validTime(value.lastFixAt) : null,
  };
};

/**
 * The member's own old or missing location ({ since }), from their monitoring row, which the Tool writes by its
 * `Turns red after`; null while the location is fresh.
 */
export const ownOldLocation = (status) => {
  const monitoring = monitoringView(status?.status?.monitoring);
  return monitoring?.location ? { since: monitoring.lastFixAt } : null;
};

const episodeView = (value) =>
  PHASES.has(value?.phase)
    ? {
        phase: value.phase,
        deadline: validTime(value.deadline),
        remainingSeconds:
          Number.isSafeInteger(value.remainingSeconds) && value.remainingSeconds >= 0
            ? value.remainingSeconds
            : null,
      }
    : null;

const pausedPart = (episode, withTime, withoutTime) =>
  episode.remainingSeconds === null
    ? part(withoutTime)
    : part(withTime, { left: formatCountdown(episode.remainingSeconds * 1000) });

const speedhuntPings = (count, limit) => {
  if (!count) return part('gameNowNoPing');
  return limit ? part('gameNowPingOf', { count, limit }) : part('gameNowPing', { count });
};

// Why a hunter proximity joker does not watch (PlayerView.hunterProximity.pausedReason).
const PROXIMITY_PAUSED_KEYS = {
  gameStopped: 'gameNowHunterProximityPausedGameStopped',
  noController: 'gameNowHunterProximityPausedNoController',
  ownGps: 'gameNowHunterProximityPausedOwnGps',
};

// What the warning of a joker that works with old locations says (hunterProximity.outdated): to the holder, and to
// spectators about the holder.
const PROXIMITY_OUTDATED_KEYS = {
  own: 'gameNowHunterProximityOutdatedOwn',
  hunters: 'gameNowHunterProximityOutdatedHunters',
  both: 'gameNowHunterProximityOutdatedBoth',
};
const PARTICIPANT_PROXIMITY_OUTDATED_KEYS = {
  own: 'gameNowParticipantHunterProximityOutdatedOwn',
  hunters: 'gameNowHunterProximityOutdatedHunters',
  both: 'gameNowParticipantHunterProximityOutdatedBoth',
};

// A hunter proximity joker's row while hunters are inside (only while it watches and reports a count).
const huntersInside = (view) => (view.watching && view.huntersInside > 0 ? view.huntersInside : 0);

// The radius and end time of a hunter proximity joker as " · within 150 m · until 14:30" (each part only when known).
const proximityDetails = (view) => ({
  more: [
    view.radiusMeters ? part('gameNowHunterProximityRadius', { radius: view.radiusMeters }) : null,
    view.endsAt ? part('gameNowHunterProximityUntil', { time: clock(view.endsAt) }) : null,
  ].filter(Boolean),
});

// A paused joker's own reason; a missing or unknown one is just "Paused".
const pausedProximityPart = (reason) =>
  part(PROXIMITY_PAUSED_KEYS[reason] ?? 'gameNowHunterProximityPaused');

// Red while hunters are inside; green only while it watches with up-to-date locations.
const proximitySeverity = (view) => {
  if (huntersInside(view)) return 'red';
  return view.watching && !view.outdated ? 'green' : 'orange';
};

// What was exceeded, per unit of the limit; a visit has a time limit of its own.
const PENALTY_CAUSE_KEYS = {
  rides: 'gameNowPenaltyRides',
  stations: 'gameNowPenaltyStations',
  minutes: 'gameNowPenaltyTime',
};
const penaltyCause = ({ penaltyType, penaltyUnit, penaltyScope }) => {
  const type = transportTypeKey(penaltyType);
  const key =
    penaltyUnit === 'minutes' && penaltyScope === 'visit'
      ? 'gameNowPenaltyVisitTime'
      : PENALTY_CAUSE_KEYS[penaltyUnit];
  return type && key ? part(key, { type: { text: type } }) : null;
};

/** The own penalties that reach hunters now: a break that protects from them leaves hunters out. */
const penaltiesView = (status) =>
  list(status.live).filter(
    (item) =>
      item?.source === 'penalty' &&
      (item.audiences == null || audiencesView(item.audiences).includes('hunters')),
  );

/** The row of the open ride or visit: blue, orange shortly before the time is up or without stations, red above. */
const transportRow = ({ open }) => {
  let severity = 'blue';
  if (open.over) severity = 'red';
  else if (
    open.stationsMissing ||
    (open.leftSeconds !== null && open.leftSeconds <= TIME_WARNING_SECONDS)
  ) {
    severity = 'orange';
  }
  return row({
    id: `transport:${open.ref}`,
    severity,
    icon: open.type,
    title: part('gameTransportEntrySince', {
      type: { text: transportTypeKey(open.type) },
      time: clock(open.enteredAt),
    }),
    detail: [
      open.notSent ? part('gameTransportNotSent') : null,
      open.total.allowed === null ? null : valuePart({ amount: open.total.amount }),
      open.stationsMissing ? part('gameTransportStationsMissing') : null,
      open.timeUp ? part('gameTransportTimeUp') : null,
      open.paused && !open.timeUp ? part('gameTransportPaused') : null,
    ],
    deadline: open.timeUp ? null : open.limitAt,
  });
};

const positiveCount = (value) => (Number.isSafeInteger(value) && value > 0 ? value : 0);

// The announced playing field that applies to the member (nextField), while its activation is still to come.
const nextFieldPart = (status, offsetMs, now) => {
  const activeAt = validTime(status.nextField?.activeAt);
  const left = activeAt ? remainingMs(activeAt, offsetMs, now) : 0;
  return left
    ? part('gameNowNextField', { time: clock(activeAt), left: formatCountdown(left) })
    : null;
};

/** P1–P12, the own rides and penalties, and the P11 info line. */
const participantRows = ({
  status,
  memberId,
  running,
  offsetMs,
  now,
  requests,
  jokers,
  timetable,
  transport,
  transportQueue,
}) => {
  const roster = new Map(participantOverviewView(status).map((item) => [item.memberId, item]));
  if (roster.get(memberId)?.caught) {
    return {
      caught: true,
      rows: [row({ id: 'caught', severity: 'grey', icon: 'caught', title: part('gameNowCaught') })],
      info: null,
    };
  }
  const who = (id, name) => ({
    member: nonBlank(name) ?? roster.get(id)?.name ?? `#${id}`,
    role: roster.get(id)?.role ?? null,
    number: roster.get(id)?.number ?? null,
  });
  const rows = [];

  // A penalty first: a break does not hide the member from it, unless the settings say so.
  const pause = breakView(status.break, offsetMs, now);
  const penalties = penaltiesView(status);
  penalties.forEach((item, index) => {
    const endsAt = validTime(item.endsAt);
    const untilLeft =
      item.penaltyType === 'building'
        ? 'gameNowPenaltyUntilLeftBuilding'
        : 'gameNowPenaltyUntilLeft';
    rows.push(
      row({
        id: `penalty:${index}`,
        severity: 'red',
        icon: 'live',
        title: part(pause.state === 'none' ? 'gameNowPenalty' : 'gameNowPenaltyOnBreak'),
        detail: [penaltyCause(item), endsAt ? until(endsAt) : part(untilLeft)],
        deadline: endsAt,
      }),
    );
  });

  // P2: the anonymous speedhunt progress, the same for its target and everyone else.
  const speedhunt = status.speedhunt;
  if (speedhunt?.active === true) {
    const last = list(speedhunt.pingHistory)
      .map((item) => validTime(item?.sentAt))
      .filter(Boolean)
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
    rows.push(
      row({
        id: 'speedhunt',
        severity: 'red',
        icon: 'speedhunt',
        title: part('gameNowSpeedhunt'),
        detail: [
          speedhuntPings(positiveCount(speedhunt.pingCount), positiveCount(speedhunt.pingLimit)),
          last ? part('gameNowLastPingAt', { time: clock(last) }) : null,
        ],
      }),
    );
  }

  // P3, one row per stream group (same source, deadline and reason), and, merged with P5 while the own geofence
  // live ping reaches hunters (PD5), one red row.
  const live = mergeStreams(
    list(status.live)
      .filter((item) => OWN_LIVE_SOURCES.has(item?.source))
      .map((item) => ({
        source: item.source,
        audiences: audiencesView(item.audiences),
        endsAt: validTime(item.endsAt),
        reason: nonBlank(item.reason),
      }))
      .filter((item) => item.audiences.length),
  );
  const monitoring = monitoringView(status.monitoring);
  const merged = monitoring?.outsideSince
    ? live.findIndex((item) => item.source === 'geofence' && item.audiences.includes('hunters'))
    : -1;
  live.forEach((item, index) => {
    const audiences = { audiences: item.audiences };
    rows.push(
      index === merged
        ? row({
            id: `live:${index}`,
            severity: 'red',
            icon: 'outside',
            title: part('gameNowOutsideLive', { audiences }),
            detail: [
              until(item.endsAt),
              item.reason ? valuePart(item.reason) : null,
              part('gameNowGoBackIn'),
            ],
            deadline: item.endsAt,
          })
        : row({
            id: `live:${index}`,
            severity: item.audiences.includes('hunters') ? 'red' : 'blue',
            icon: 'live',
            title: part('gameNowOwnLive', { audiences }),
            detail: [until(item.endsAt), valuePart({ liveReason: item })],
            deadline: item.endsAt,
          }),
    );
  });

  // P4
  if (status.exposed === true) {
    rows.push(
      row({
        id: 'exposed',
        severity: 'red',
        icon: 'circle',
        title: part('gameNowExposed'),
        detail: [part('gameNowMoveApart')],
      }),
    );
  }

  // P5 and P12
  if (monitoring?.outsideSince && merged < 0) {
    rows.push(
      row({
        id: 'outside',
        severity: 'orange',
        icon: 'outside',
        title: part('gameNowOutside', { time: clock(monitoring.outsideSince) }),
        detail: [
          monitoring.liveAt ? part('gameNowLivePingAt', { time: clock(monitoring.liveAt) }) : null,
          part('gameNowGoBackIn'),
        ],
        deadline: monitoring.liveAt,
      }),
    );
  }
  if (monitoring?.location) {
    let title = part(monitoring.location === 'stale' ? 'gameNowGpsStale' : 'gameNowGpsNone');
    if (monitoring.lastFixAt)
      title = part('gameNowGpsSince', { time: clock(monitoring.lastFixAt) });
    // Nothing is checked while the game is stopped.
    const effect =
      monitoring.location === 'stale' ? 'gameNowLastLocationCounts' : 'gameNowChecksWait';
    rows.push(
      row({
        id: 'gps',
        severity: 'orange',
        icon: 'gps',
        title,
        detail: [running ? part(effect) : null],
      }),
    );
  }

  // P6 and P10
  for (const item of list(status.proximity)) {
    const otherId = positiveId(item?.memberId);
    const episode = episodeView(item);
    if (otherId && episode) {
      const name = who(otherId, item.name);
      if (episode.phase === 'separating') {
        rows.push(
          row({
            id: `proximity:${otherId}`,
            severity: 'blue',
            icon: 'separated',
            title: part('gameNowSeparated', { name }),
            detail: [
              episode.deadline
                ? part('gameNowAccessEnds', { time: clock(episode.deadline) })
                : null,
            ],
            deadline: episode.deadline,
          }),
        );
      } else {
        const details = {
          close: [
            episode.deadline ? part('gameNowCircleAt', { time: clock(episode.deadline) }) : null,
            part('gameNowSeeEachOther'),
          ],
          paused: [pausedPart(episode, 'gameNowCountdownPaused', 'gameNowPaused')],
          overdue: [part('gameNowMoveApart')],
        };
        rows.push(
          row({
            id: `proximity:${otherId}`,
            severity: 'orange',
            icon: 'close',
            title: part('gameNowTooClose', { name }),
            detail: details[episode.phase],
            deadline: episode.phase === 'close' ? episode.deadline : null,
          }),
        );
      }
    }
  }

  // P7
  if (pause.state !== 'none') {
    let title = part('gameNowBreak');
    if (penalties.length) {
      title = pause.endsAt
        ? part('gameNowBreakPenaltyUntil', { time: clock(pause.endsAt) })
        : part('gameNowBreakPenalty');
    } else if (pause.endsAt) {
      title = part('gameNowBreakUntil', { time: clock(pause.endsAt) });
    }
    rows.push(
      row({
        id: 'break',
        severity: 'green',
        icon: 'break',
        title,
        deadline: pause.endsAt,
      }),
    );
  }

  // P7b: the member's own hunter proximity joker, with why it is paused while it does not watch.
  const proximityJoker = hunterProximityView(status.hunterProximity, offsetMs, now);
  if (proximityJoker.state !== 'none') {
    const inside = huntersInside(proximityJoker);
    rows.push(
      row({
        id: 'hunterProximity',
        severity: proximitySeverity(proximityJoker),
        icon: 'radar',
        title: inside
          ? part(
              proximityJoker.radiusMeters
                ? 'gameNowHunterProximityInside'
                : 'gameNowHunterProximityInsideNear',
              {
                count: { hunterCount: inside },
                radius: proximityJoker.radiusMeters,
                details: {
                  more: proximityJoker.huntersInsideSince
                    ? [
                        part('gameNowHunterProximityInsideSince', {
                          time: clock(proximityJoker.huntersInsideSince),
                        }),
                      ]
                    : [],
                },
              },
            )
          : part('gameNowHunterProximity', { details: proximityDetails(proximityJoker) }),
        detail: [
          proximityJoker.watching ? null : pausedProximityPart(proximityJoker.pausedReason),
          proximityJoker.outdated ? part(PROXIMITY_OUTDATED_KEYS[proximityJoker.outdated]) : null,
        ],
        deadline: proximityJoker.endsAt,
      }),
    );
  }

  const ownTransport = transportView(transport, offsetMs, now, transportQueue);
  if (ownTransport?.open) rows.push(transportRow(ownTransport));

  // P8: a live relay until its deadline, otherwise the newest one-off relay for RELAY_ROW_MS (PD4).
  const relay = status.hunterPositions;
  if (relay && typeof relay === 'object') {
    const liveUntil = validTime(relay.liveUntil);
    const deliveredAt = validTime(relay.lastDeliveredAt);
    if (relay.live === true) {
      rows.push(
        row({
          id: 'hunterPositions',
          severity: 'blue',
          icon: 'hunters',
          title: liveUntil
            ? part('gameNowHunterPositionsUntil', { time: clock(liveUntil) })
            : part('gameNowHunterPositionsLive'),
          detail: [
            part(relay.liveDelivered === true ? 'gameNowSeeMap' : 'gameNowHunterPositionsWaiting'),
          ],
          deadline: liveUntil,
        }),
      );
    } else if (deliveredAt && serverNow(offsetMs, now) - Date.parse(deliveredAt) < RELAY_ROW_MS) {
      rows.push(
        row({
          id: 'hunterPositions',
          severity: 'blue',
          icon: 'hunters',
          title: part('gameNowHunterPositionsDelivered', { time: clock(deliveredAt) }),
          detail: [part('gameNowSeeMap')],
        }),
      );
    }
  }

  // P9: one row per stream group of another participant (same source and deadline).
  mergeStreams(
    list(status.receiving)
      .filter((item) => positiveId(item?.memberId) && OWN_LIVE_SOURCES.has(item.source))
      .map((item) => ({
        memberId: item.memberId,
        name: item.name,
        source: item.source,
        endsAt: validTime(item.endsAt),
      })),
  ).forEach((item, index) => {
    rows.push(
      row({
        id: `receiving:${item.memberId}:${index}`,
        severity: 'blue',
        icon: 'receiving',
        title: part('gameNowReceiving', { name: who(item.memberId, item.name) }),
        detail: [until(item.endsAt), valuePart({ liveReason: { source: item.source } })],
        deadline: item.endsAt,
      }),
    );
  });

  // P11
  let info = null;
  if (running) {
    const current = serverNow(offsetMs, now);
    const nextPing = timetableView(timetable, {
      participants: [{ memberId, caught: false, break: pause }],
      offsetMs,
      now,
      running,
      timetableRunning: true,
    }).find((item) => item.upcoming && item.state === 'scheduled');
    const nextBreak = plannedBreaksView(status, requests, offsetMs, now)[0];
    const nextFake = reservationsView(jokers)
      .filter(
        (item) =>
          item.type === 'fakePing' &&
          item.use === 'timetable' &&
          item.kind === 'armed' &&
          item.scheduledAt &&
          Date.parse(item.scheduledAt) > current,
      )
      .sort((a, b) => Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt))[0];
    const parts = [
      nextFieldPart(status, offsetMs, now),
      nextPing
        ? part('gameNowNextPing', {
            time: clock(nextPing.scheduledAt),
            left: formatCountdown(nextPing.remainingMs),
          })
        : null,
      nextBreak && nextBreak.due ? part('gameNowNextBreakDue') : null,
      nextBreak && !nextBreak.due
        ? part('gameNowNextBreak', { time: clock(nextBreak.startsAt) })
        : null,
      nextFake ? part('gameNowNextFake', { time: clock(nextFake.scheduledAt) }) : null,
    ].filter(Boolean);
    info = parts.length ? { key: 'gameNowNext', parts } : null;
  }
  return { caught: false, rows, info };
};

/** H1–H6 for hunters (roster labels) and spectators (names with roles, plus S1–S4), and the H5 info line. */
const sessionRows = ({
  role,
  status,
  running,
  offsetMs,
  now,
  circles,
  requests,
  jokers,
  timetable,
}) => {
  const spectator = role === 'spectator';
  const participants = participantsView(status, offsetMs, now);
  const byId = new Map(participants.map((item) => [item.memberId, item]));
  const who = (id, name) => ({
    member: nonBlank(name) ?? byId.get(id)?.name ?? `#${id}`,
    role: spectator ? (byId.get(id)?.role ?? null) : null,
    number: spectator ? (byId.get(id)?.number ?? null) : null,
  });
  const shares = liveSharesView(status);
  const rows = [];

  // H1
  const hunted = new Set();
  for (const participant of participants) {
    const { speedhunt } = participant;
    if (!participant.caught && (speedhunt.running || speedhunt.live)) {
      hunted.add(participant.memberId);
      const liveUntil = speedhunt.live ? validTime(speedhunt.liveUntil) : null;
      const share = spectator
        ? shares.find(
            (item) => item.memberId === participant.memberId && item.source === 'speedhunt',
          )
        : null;
      let live = [];
      if (speedhunt.live && share?.audiences.length) {
        live = [
          part('gameNowLiveTo', { audiences: { audiences: share.audiences } }),
          until(liveUntil),
        ];
      } else if (speedhunt.live) {
        live = [liveUntil ? part('gameLiveUntil', { time: clock(liveUntil) }) : part('gameLive')];
      }
      rows.push(
        row({
          id: `speedhunt:${participant.memberId}`,
          severity: 'red',
          icon: 'speedhunt',
          title: part('gameNowSpeedhuntOn', { name: who(participant.memberId) }),
          detail: [
            speedhunt.running
              ? speedhuntPings(speedhunt.pings, positiveCount(status.limits?.pingsPerSpeedhunt))
              : null,
            ...live,
          ],
          deadline: liveUntil,
        }),
      );
    }
  }

  // H2 (hunters) and S1 (spectators): every live share except the speedhunt H1 already shows.
  const geofenceToHunters = new Set();
  shares.forEach((share, index) => {
    if (share.source === 'speedhunt' && hunted.has(share.memberId)) return;
    if (spectator && !share.audiences.length) return;
    const toHunters = !spectator || share.audiences.includes('hunters');
    if (share.source === 'geofence' && toHunters) geofenceToHunters.add(share.memberId);
    const name = who(share.memberId, share.name);
    rows.push(
      row({
        id: `share:${share.memberId}:${index}`,
        severity: toHunters ? 'red' : 'blue',
        icon: 'live',
        title: spectator
          ? part('gameNowShareTo', { name, audiences: { audiences: share.audiences } })
          : part('gameNowShareHunters', { name }),
        detail: [until(share.endsAt), valuePart({ liveReason: share })],
        deadline: share.endsAt,
      }),
    );
  });

  // H3: the circles on the map, from the store.
  const shown = list(circles).filter((circle) => validProximityCircle(circle, now));
  if (shown.length) {
    const players = shown.reduce((sum, circle) => sum + circle.playerCount, 0);
    const supporters = shown.reduce((sum, circle) => sum + circle.supporterCount, 0);
    rows.push(
      row({
        id: 'circles',
        severity: 'orange',
        icon: 'circle',
        title:
          shown.length === 1
            ? part('gameNowCircleOne')
            : part('gameNowCircles', { count: shown.length }),
        detail: [
          players ? valuePart({ roleCount: 'player', count: players }) : null,
          supporters ? valuePart({ roleCount: 'supporter', count: supporters }) : null,
        ],
      }),
    );
  }

  // H4
  const resting = participants.filter((item) => !item.caught && item.break.state !== 'none');
  if (resting.length > BREAK_ROW_LIMIT) {
    const next = resting
      .map((item) => item.break.endsAt)
      .filter(Boolean)
      .sort((a, b) => Date.parse(a) - Date.parse(b))[0];
    rows.push(
      row({
        id: 'breaks',
        severity: 'green',
        icon: 'break',
        title: next
          ? part('gameNowBreaks', { count: resting.length, time: clock(next) })
          : part('gameNowBreaksOpen', { count: resting.length }),
        deadline: next ?? null,
      }),
    );
  } else {
    for (const item of resting) {
      const name = who(item.memberId);
      rows.push(
        row({
          id: `break:${item.memberId}`,
          severity: 'green',
          icon: 'break',
          title: item.break.endsAt
            ? part('gameNowParticipantBreak', { name, time: clock(item.break.endsAt) })
            : part('gameNowParticipantBreakOpen', { name }),
          deadline: item.break.endsAt,
        }),
      );
    }
  }

  // S5: one row per active hunter proximity joker (spectators only; hunters never learn of it).
  if (spectator) {
    for (const item of hunterProximityListView(status.hunterProximity, offsetMs, now)) {
      const name = who(item.memberId);
      const inside = huntersInside(item);
      rows.push(
        row({
          id: `hunterProximity:${item.memberId}`,
          severity: proximitySeverity(item),
          icon: 'radar',
          title: inside
            ? part(
                item.radiusMeters
                  ? 'gameNowParticipantHunterProximityInside'
                  : 'gameNowParticipantHunterProximityInsideNear',
                { name, count: { hunterCount: inside }, radius: item.radiusMeters },
              )
            : part('gameNowParticipantHunterProximity', {
                name,
                details: proximityDetails(item),
              }),
          detail: [
            item.watching ? null : part('gameNowParticipantHunterProximityNotWatching'),
            item.outdated
              ? part(PARTICIPANT_PROXIMITY_OUTDATED_KEYS[item.outdated], { name })
              : null,
          ],
          deadline: item.endsAt,
        }),
      );
    }
  }

  if (spectator) {
    // S2 (unless the geofence live share already says so) and S4
    for (const item of list(status.monitoring)) {
      const memberId = positiveId(item?.memberId);
      const state = monitoringView(item);
      if (byId.has(memberId) && state) {
        const name = who(memberId);
        if (state.outsideSince && !geofenceToHunters.has(memberId)) {
          rows.push(
            row({
              id: `outside:${memberId}`,
              severity: 'orange',
              icon: 'outside',
              title: part('gameNowMemberOutside', { name }),
              detail: [
                part('gameNowSince', { time: clock(state.outsideSince) }),
                state.liveAt ? part('gameNowLivePingAt', { time: clock(state.liveAt) }) : null,
              ],
              deadline: state.liveAt,
            }),
          );
        }
        if (state.location) {
          let title = part(
            state.location === 'stale' ? 'gameNowMemberGpsStale' : 'gameNowMemberGpsNone',
            { name },
          );
          if (state.lastFixAt) {
            title = part('gameNowMemberGpsSince', { name, time: clock(state.lastFixAt) });
          }
          rows.push(row({ id: `gps:${memberId}`, severity: 'orange', icon: 'gps', title }));
        }
      }
    }
    // S3
    for (const item of list(status.proximity)) {
      const [first, second] = list(item?.memberIds).map(positiveId);
      const episode = episodeView(item);
      if (
        list(item?.memberIds).length === 2 &&
        byId.has(first) &&
        byId.has(second) &&
        first !== second &&
        CLOSE_PHASES.has(episode?.phase)
      ) {
        const details = {
          close: [
            episode.deadline
              ? part('gameNowPairCircleAt', { time: clock(episode.deadline) })
              : null,
          ],
          paused: [pausedPart(episode, 'gameNowPairPaused', 'gameNowPairPausedOpen')],
          overdue: [part('gameNowPairOverdue')],
        };
        rows.push(
          row({
            id: `pair:${first}:${second}`,
            severity: 'orange',
            icon: 'close',
            title: part('gameNowPairTooClose', { first: who(first), second: who(second) }),
            detail: details[episode.phase],
            deadline: episode.phase === 'close' ? episode.deadline : null,
          }),
        );
      }
    }
  }

  // H6: the session's speedhunt requests that wait for approval or are being carried out.
  for (const request of sortedRequests(requests)) {
    const state = requestState(request);
    if (SPEEDHUNT_REQUESTS.includes(request.type) && OPEN_SPEEDHUNT_STATES.has(state)) {
      rows.push(
        row({
          id: `request:${request.id}`,
          severity: 'blue',
          icon: 'request',
          title: part(
            state === 'awaitingApproval' ? 'gameNowRequestAwaiting' : 'gameNowRequestExecuting',
            {
              action: { text: `gameRequestType${capitalized(request.type)}` },
              name: who(request.targetMemberId, request.targetLabel),
            },
          ),
        }),
      );
    }
  }

  // H5
  let info = null;
  if (running) {
    const pool = role === 'hunter' ? speedhuntPoolView(jokers) : null;
    const next =
      role === 'hunter'
        ? timetableSlotsView(timetable, offsetMs, now).find((item) => item.upcoming)
        : timetableView(timetable, {
            participants,
            offsetMs,
            now,
            running,
            timetableRunning: true,
          }).find((item) => item.upcoming && item.state === 'scheduled');
    const parts = [
      participants.length
        ? part('gameNowInGame', {
            inGame: participants.filter((item) => !item.caught).length,
            total: participants.length,
          })
        : null,
      pool
        ? part(pool.available === 1 ? 'gameNowJokersOne' : 'gameNowJokers', {
            count: pool.available,
          })
        : null,
      nextFieldPart(status, offsetMs, now),
      next
        ? part('gameNowNextSlot', {
            time: clock(next.scheduledAt),
            left: formatCountdown(next.remainingMs),
          })
        : null,
    ].filter(Boolean);
    info = parts.length ? { key: null, parts } : null;
  }
  return { caught: false, rows, info };
};

/** Red > orange > green > blue (caught first), then the soonest deadline, then the order of the rows. */
const sortRows = (rows) =>
  rows
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.item.severity] - SEVERITY_ORDER[b.item.severity] ||
        timeOf(a.item.deadline) - timeOf(b.item.deadline) ||
        a.index - b.index,
    )
    .map(({ item }) => item);

/**
 * The member's "Now" rows `{ id, severity, icon, title, detail, deadline, remainingMs }`, sorted, the first
 * NOW_ROW_LIMIT of them (`visible`), how many are hidden behind "N more", and the info line (P11 or H5, only
 * while the game runs). A caught participant gets only P1. `remainingMs` is 0 once a deadline has passed; the
 * row stays until the next status read replaces it. `now` is this device's time, `offsetMs` the server clock's
 * lead; `circles` are the proximity circles in the store (hunters and spectators), `transport` the stored answer of
 * /api/game-transport and `transportQueue` the taps that are not sent yet.
 */
export const nowRows = ({
  role,
  memberId = null,
  status,
  running = false,
  offsetMs = 0,
  now = Date.now(),
  circles = [],
  requests = [],
  jokers = null,
  timetable = [],
  transport = null,
  transportQueue = null,
} = {}) => {
  const empty = { caught: false, rows: [], visible: [], hidden: 0, info: null };
  if (!status || typeof status !== 'object') return empty;
  const input = {
    role,
    memberId,
    status,
    running,
    offsetMs,
    now,
    circles,
    requests,
    jokers,
    timetable,
    transport,
    transportQueue,
  };
  let result;
  if (holdsJokers(role)) result = participantRows(input);
  else if (role === 'hunter' || role === 'spectator') result = sessionRows(input);
  else return empty;
  const rows = sortRows(result.rows).map((item) => ({
    ...item,
    remainingMs: item.deadline === null ? null : remainingMs(item.deadline, offsetMs, now),
  }));
  const visible = rows.slice(0, NOW_ROW_LIMIT);
  return {
    caught: result.caught,
    rows,
    visible,
    hidden: rows.length - visible.length,
    info: result.info,
  };
};

const valueText = (t, value) => {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return String(value);
  if ('clock' in value) return formatClock(value.clock);
  if ('member' in value) return nameWithGroup(t, value.member, value.role, value.number);
  if ('audiences' in value) {
    return listText(
      t,
      value.audiences.map((audience) => groupPlural(t, AUDIENCE_ROLES[audience])),
    );
  }
  if ('hunterCount' in value) {
    const group = t.groups?.hunter;
    if (group) return t('gameNowHunterCountNamed', { count: value.hunterCount, group });
    return t(value.hunterCount === 1 ? 'gameNowHuntersOne' : 'gameNowHunters', {
      count: value.hunterCount,
    });
  }
  if ('roleCount' in value) {
    const group = t.groups?.[value.roleCount];
    if (group) return t('gameNowGroupCount', { group, count: value.count });
    const [one, many] = COUNT_KEYS[value.roleCount];
    return t(value.count === 1 ? one : many, { count: value.count });
  }
  // Further parts after a title, each behind " · " (none gives no text).
  if ('more' in value) return value.more.map((item) => ` · ${partText(t, item)}`).join('');
  if ('liveReason' in value) return liveShareReason(t, value.liveReason);
  if ('amount' in value) return amountText(t, value.amount);
  if ('text' in value) return t(value.text);
  return '';
};

const partText = (t, item) =>
  item.key
    ? t(
        item.key,
        Object.fromEntries(
          Object.entries(item.values).map(([name, value]) => [name, valueText(t, value)]),
        ),
      )
    : valueText(t, item.value);

/** A row's title and one line of detail, with `t` from useGameTranslation. */
export const nowText = (t, item) => ({
  title: partText(t, item.title),
  detail: item.detail
    .map((detail) => partText(t, detail))
    .filter(Boolean)
    .join(' · '),
});

/** The info line, e.g. "Next: your Silenthunt-Ping 14:45 (12:55) · break planned 15:10". */
export const nowInfoText = (t, info) => {
  const items = info.parts.map((item) => partText(t, item)).join(' · ');
  return info.key ? t(info.key, { items }) : items;
};

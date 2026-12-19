import { Fragment, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import {
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  Divider,
  List,
  ListItem,
  ListItemText,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useCatch } from '../reactHelper';
import fetchOrThrow from '../common/util/fetchOrThrow';
import {
  JOKER_REQUESTS,
  JOKER_TYPES,
  TIMED_JOKER_TYPES,
  availableDurations,
  breakView,
  canCancelRequest,
  fakeStillAllowed,
  formatClock,
  formatCountdown,
  effectiveDuration,
  hunterProximityRequest,
  inventoryByType,
  isOpenRequest,
  jokerAvailability,
  ownFakeRunTokens,
  participantOverviewView,
  plannedBreaksView,
  requestGameSync,
  requestState,
  requestedDuration,
  reservationsView,
  runningFakeChoice,
  selectedRunningFakeChoice,
  serverNow,
  sortedRequests,
  timetableView,
} from './gameView';
import useGameTranslation from './useGameTranslation';
import useNow from './useNow';
import TimetableCard from './TimetableCard';
import ParticipantOverviewCard from './ParticipantOverviewCard';
import FakePlanDialog from './FakePlanDialog';
import BreakPlanDialog from './BreakPlanDialog';
import { capitalized, durationLabel, requestStateColors } from './gameText';
import { ownTrackerId } from '../main/gameMap';

const jokerLabels = {
  hunterPositions: 'gameJokerHunterPositions',
  hunterProximity: 'gameJokerHunterProximity',
  break: 'gameJokerBreak',
  fakePing: 'gameJokerFakePing',
};

const reasonTexts = {
  stopped: 'gameReasonStopped',
  open: 'gameReasonOpen',
  none: 'gameReasonNone',
  onBreak: 'gameReasonOnBreak',
  speedhunt: 'gameReasonSpeedhunt',
  noPing: 'gameReasonNoPing',
  planned: 'gameReasonPlanned',
  noFakeUse: 'gameReasonNoFakeUse',
  noRunningHunt: 'gameReasonNoRunningHunt',
  runningFakePlanned: 'gameReasonRunningFakePlanned',
  caught: 'gameReasonCaught',
  hunterProximityActive: 'gameReasonHunterProximityActive',
};

const actionLabels = {
  hunterPositions: 'gameJokerUse',
  hunterProximity: 'gameJokerUse',
  fakePing: 'gameFakePlan',
};

const coordinate = (item) =>
  item.latitude !== null && item.longitude !== null
    ? `${item.latitude.toFixed(5)}, ${item.longitude.toFixed(5)}`
    : null;

// "20 min" or "1:30 min"; null for no duration.
const durationText = (t, seconds) => durationLabel(t, seconds) || null;

const post = (url, body) =>
  fetchOrThrow(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });

const BreakDetails = ({ view, availability, planned, onUse, onCancel, busy }) => {
  const t = useGameTranslation();
  return (
    <Stack spacing={1}>
      {/* The Now panel shows a running break with its countdown. */}
      {view.state === 'none' && <Typography>{t('gameBreakNone')}</Typography>}
      {planned.length > 0 && (
        <List dense disablePadding>
          {planned.map((item) => (
            <ListItem
              key={item.id}
              disableGutters
              secondaryAction={
                item.cancellable ? (
                  <Button size="small" disabled={busy} onClick={() => onCancel(item)}>
                    {t('gameCancel')}
                  </Button>
                ) : null
              }
            >
              <ListItemText
                primary={
                  item.due
                    ? t('gameBreakPlannedDue')
                    : t('gameBreakPlanned', { time: formatClock(item.startsAt) })
                }
                secondary={
                  [
                    item.kind === 'held' ? t('gameReservationHeldState') : null,
                    durationText(t, item.durationSeconds),
                    !item.due && item.remainingMs !== null
                      ? t('gameBreakStartsIn', { time: formatCountdown(item.remainingMs) })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(' · ') || null
                }
                sx={item.cancellable ? { pr: 10 } : undefined}
              />
            </ListItem>
          ))}
        </List>
      )}
      <Stack direction="row" sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        <Button
          size="small"
          variant="contained"
          disabled={!availability.enabled || busy}
          onClick={onUse}
        >
          {t('gameBreakTakeOrPlan')}
        </Button>
        {!availability.enabled && (
          <Typography variant="caption" color="textSecondary">
            {t(reasonTexts[availability.reason])}
          </Typography>
        )}
      </Stack>
    </Stack>
  );
};

const JokersCard = ({
  inventory,
  availability,
  breakStatus,
  plannedBreaks,
  onUse,
  onCancelBreak,
  busy,
}) => {
  const t = useGameTranslation();
  return (
    <Card variant="outlined">
      <CardContent sx={{ pb: 0 }}>
        <Typography variant="h6">{t('gameJokers')}</Typography>
      </CardContent>
      <List dense>
        {JOKER_TYPES.map((type) => {
          const item = inventory[type];
          const usable = Boolean(actionLabels[type]);
          const secondary = [
            t('gameJokerCounts', {
              available: item.available,
              reserved: item.reserved,
              used: item.used,
            }),
            TIMED_JOKER_TYPES.includes(type) && item.durations.length
              ? item.durations
                  .map((entry) =>
                    t('gameJokerDurationItem', {
                      duration: durationLabel(t, entry.durationSeconds),
                      available: entry.available,
                    }),
                  )
                  .join(', ')
              : null,
            item.overAllocated ? t('gameJokerOver', { count: item.overAllocated }) : null,
            usable && !availability[type].enabled
              ? t(reasonTexts[availability[type].reason])
              : null,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <ListItem
              key={type}
              sx={type === 'break' ? { display: 'block' } : undefined}
              secondaryAction={
                usable ? (
                  <Button
                    size="small"
                    variant="contained"
                    disabled={!availability[type].enabled || busy}
                    onClick={() => onUse(type)}
                  >
                    {t(actionLabels[type])}
                  </Button>
                ) : null
              }
            >
              <ListItemText
                primary={t(jokerLabels[type])}
                secondary={secondary}
                sx={usable ? { pr: 10 } : undefined}
              />
              {type === 'break' && (
                <BreakDetails
                  view={breakStatus}
                  availability={availability.break}
                  planned={plannedBreaks}
                  onUse={() => onUse(type)}
                  onCancel={onCancelBreak}
                  busy={busy}
                />
              )}
            </ListItem>
          );
        })}
      </List>
    </Card>
  );
};

const reservationText = (t, item) => {
  if (item.kind === 'held' && !item.use && !item.startsAt) {
    return t('gameReservationHeld', { joker: t(jokerLabels[item.type]), id: item.requestId });
  }
  if (item.kind === 'bound') {
    const label =
      item.use === 'runningSpeedhunt' ? 'gameReservationUsedRunning' : 'gameReservationBound';
    return t(label, { number: item.pingNumber });
  }
  if (item.type === 'break') {
    return t('gameReservationArmedBreak', { time: formatClock(item.startsAt) });
  }
  if (item.use === 'timetable') {
    return t('gameReservationArmedTimetable', { time: formatClock(item.scheduledAt) });
  }
  return t(
    item.use === 'runningSpeedhunt'
      ? 'gameReservationArmedRunning'
      : 'gameReservationArmedSpeedhunt',
    { number: item.pingNumber },
  );
};

const reservationStates = {
  held: ['gameReservationHeldState', 'default'],
  armed: ['gameReservationArmed', 'info'],
  bound: ['gameReservationUsed', 'success'],
};

const ReservationsCard = ({ reservations, onCancel, busy }) => {
  const t = useGameTranslation();
  return (
    <Card variant="outlined">
      <CardContent sx={{ pb: 0 }}>
        <Typography variant="h6">{t('gameReservations')}</Typography>
      </CardContent>
      {reservations.length ? (
        <List dense>
          {reservations.map((item) => {
            const [label, color] = reservationStates[item.kind];
            return (
              <ListItem
                key={item.id}
                secondaryAction={
                  item.cancellable ? (
                    <Button size="small" disabled={busy} onClick={() => onCancel(item)}>
                      {t('gameCancel')}
                    </Button>
                  ) : null
                }
              >
                <ListItemText
                  primary={
                    <Stack
                      direction="row"
                      spacing={1}
                      sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                    >
                      <span>{reservationText(t, item)}</span>
                      <Chip size="small" color={color} label={t(label)} />
                    </Stack>
                  }
                  secondary={
                    [coordinate(item), durationText(t, item.durationSeconds)]
                      .filter(Boolean)
                      .join(' · ') || null
                  }
                  sx={item.cancellable ? { pr: 10 } : undefined}
                />
              </ListItem>
            );
          })}
        </List>
      ) : (
        <CardContent>
          <Typography color="textSecondary">{t('gameReservationsEmpty')}</Typography>
        </CardContent>
      )}
    </Card>
  );
};

const RequestsCard = ({ requests, memberId, onCancel, busy }) => {
  const t = useGameTranslation();
  return (
    <Card variant="outlined">
      <CardContent sx={{ pb: 0 }}>
        <Typography variant="h6">{t('gameRequests')}</Typography>
      </CardContent>
      {requests.length ? (
        <List dense>
          {requests.map((request, index) => {
            const state = requestState(request);
            const details = [
              formatClock(request.createdAt, true),
              durationText(t, request.parameters?.durationSeconds),
              request.message,
            ]
              .filter(Boolean)
              .join(' · ');
            const cancellable = canCancelRequest(request, memberId);
            return (
              <Fragment key={request.id}>
                {index > 0 && <Divider component="li" />}
                <ListItem
                  secondaryAction={
                    cancellable ? (
                      <Button size="small" disabled={busy} onClick={() => onCancel(request.id)}>
                        {t('gameCancel')}
                      </Button>
                    ) : null
                  }
                >
                  <ListItemText
                    primary={
                      <Stack
                        direction="row"
                        spacing={1}
                        sx={{ alignItems: 'center', flexWrap: 'wrap' }}
                      >
                        <span>{t(`gameRequestType${capitalized(request.type)}`)}</span>
                        <Chip
                          size="small"
                          color={requestStateColors[state] || 'default'}
                          label={t(`gameRequestState${capitalized(state)}`)}
                        />
                      </Stack>
                    }
                    secondary={details}
                    sx={cancellable ? { pr: 10 } : undefined}
                  />
                </ListItem>
              </Fragment>
            );
          })}
        </List>
      ) : (
        <CardContent>
          <Typography color="textSecondary">{t('gameRequestsEmpty')}</Typography>
        </CardContent>
      )}
    </Card>
  );
};

/**
 * A player's or supporter's own game: break, jokers, own timetable pings, reservations and plans
 * (fakes are planned on a map), and requests. `membership` is the member /api/game-status names.
 */
const ParticipantGameView = ({ game, membership }) => {
  const t = useGameTranslation();
  const now = useNow();
  const socket = useSelector((state) => state.session.socket);
  // The fake picker starts at the member's own tracker, found by its role marker.
  const devices = useSelector((state) => state.devices.items);
  const ownDeviceId = useMemo(() => ownTrackerId(devices, membership), [devices, membership]);
  const ownPosition = useSelector((state) => state.session.positions[ownDeviceId]);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(null);
  const [confirmDuration, setConfirmDuration] = useState(null);
  const [planning, setPlanning] = useState(null);
  const [breakPlanning, setBreakPlanning] = useState(false);

  const status = game.status?.status || {};
  const running = game.status?.running === true;
  const inventory = inventoryByType(game.jokers);
  const requests = sortedRequests(game.requests);
  const cancellableRequestIds = new Set(
    requests.filter((item) => canCancelRequest(item, membership.memberId)).map((item) => item.id),
  );
  const reservations = reservationsView(
    game.jokers,
    cancellableRequestIds,
    ownFakeRunTokens(status),
  );
  const breakStatus = breakView(status.break, game.offsetMs, now);
  const plannedBreaks = plannedBreaksView(
    status,
    requests,
    game.offsetMs,
    now,
    cancellableRequestIds,
  );
  // The member's own break marks their own pings inside it (no fake can be planned there).
  const pings = timetableView(game.timetable, {
    participants: [
      {
        memberId: membership.memberId,
        caught: false,
        break: breakStatus,
      },
    ],
    offsetMs: game.offsetMs,
    now,
    running,
    timetableRunning: game.status?.timetableRunning === true,
    connected: socket !== false,
  });
  // Timetable pings that already carry the member's fake (requested or armed).
  const planned = new Set(
    requests
      .filter(
        (item) =>
          item.type === JOKER_REQUESTS.fakePing &&
          isOpenRequest(item) &&
          Number.isSafeInteger(item.parameters?.entryId),
      )
      .map((item) => item.parameters.entryId)
      .concat(reservations.filter((item) => item.use === 'timetable').map((item) => item.entryId)),
  );
  const caught = participantOverviewView(status).some(
    (item) => item.memberId === membership.memberId && item.caught,
  );
  const availability = Object.fromEntries(
    JOKER_TYPES.map((type) => [
      type,
      jokerAvailability(type, {
        inventory,
        requests,
        status,
        running,
        offsetMs: game.offsetMs,
        now,
        pings,
        reservations,
        caught,
      }),
    ]),
  );
  const breakDurations = availableDurations(inventory.break);
  const proximityDurations = availableDurations(inventory.hunterProximity);

  const run = useCatch(async (action) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
      requestGameSync();
    }
  });

  const confirmUse = () => {
    const type = confirming;
    setConfirming(null);
    run(() =>
      post(
        '/api/game-requests',
        type === 'hunterProximity'
          ? hunterProximityRequest(requestedDuration(proximityDurations, confirmDuration))
          : { type: JOKER_REQUESTS[type] },
      ),
    );
  };

  const fakeUses = availability.fakePing.uses;
  const startJoker = (type) => {
    if (type === 'break') {
      setBreakPlanning(true);
    } else if (type === 'fakePing') {
      const kind = Object.keys(fakeUses).find((use) => fakeUses[use].enabled);
      setPlanning({ kind, runToken: runningFakeChoice(status)?.runToken });
    } else {
      // The duration choice opens on the shortest available one.
      setConfirmDuration(type === 'hunterProximity' ? (proximityDurations[0] ?? null) : null);
      setConfirming(type);
    }
  };

  const plan = (request) => {
    setPlanning(null);
    run(() => post('/api/game-requests', request));
  };

  const takeBreak = (request) => {
    setBreakPlanning(false);
    run(() => post('/api/game-requests', request));
  };

  const cancel = (url) =>
    run(async () => {
      const response = await fetch(url, { method: 'POST' });
      if (response.status === 409) {
        throw new Error(t('gameCancelPlanConflict'));
      }
      if (!response.ok) {
        throw new Error(await response.text());
      }
    });

  const cancelRequest = (id) => cancel(`/api/game-requests/${id}/cancel`);

  const cancelPlan = (item) =>
    item.kind === 'held'
      ? cancelRequest(item.requestId)
      : cancel(`/api/game-jokers/reservations/${item.reservationId}/cancel`);

  return (
    <>
      <JokersCard
        inventory={inventory}
        availability={availability}
        breakStatus={breakStatus}
        plannedBreaks={plannedBreaks}
        onUse={startJoker}
        onCancelBreak={cancelPlan}
        busy={busy}
      />
      <TimetableCard
        pings={pings}
        title={t('gameOwnPings')}
        planned={planned}
        onPlan={
          availability.fakePing.enabled && fakeUses?.timetable.enabled && !busy
            ? (ping) => {
                // The list is up to a second old: the 15 s cutoff counts at the tap.
                if (!fakeStillAllowed(ping, game.offsetMs)) return;
                setPlanning({
                  kind: 'timetable',
                  entryId: ping.entryId,
                  runToken: runningFakeChoice(status)?.runToken,
                });
              }
            : undefined
        }
      />
      <ParticipantOverviewCard status={status} ownMemberId={membership.memberId} />
      <ReservationsCard reservations={reservations} busy={busy} onCancel={cancelPlan} />
      <RequestsCard
        requests={requests}
        memberId={membership.memberId}
        busy={busy}
        onCancel={cancelRequest}
      />
      {breakPlanning && (
        <BreakPlanDialog
          available={inventory.break.available}
          durations={breakDurations}
          nowAvailability={availability.break.now ?? availability.break}
          reasonText={(reason) => t(reasonTexts[reason])}
          serverNowMs={serverNow(game.offsetMs, now)}
          onClose={() => setBreakPlanning(false)}
          onSubmit={takeBreak}
        />
      )}
      {planning && (
        <FakePlanDialog
          kind={planning.kind}
          uses={fakeUses}
          reasonText={(reason) => t(reasonTexts[reason])}
          pings={pings.filter((item) => item.upcoming && !planned.has(item.entryId))}
          initialEntryId={planning.entryId}
          pingsPerSpeedhunt={game.jokers?.pingsPerSpeedhunt ?? null}
          running={selectedRunningFakeChoice(planning.runToken, status)}
          center={
            ownPosition
              ? { latitude: ownPosition.latitude, longitude: ownPosition.longitude }
              : null
          }
          onClose={() => setPlanning(null)}
          onSubmit={plan}
        />
      )}
      <Dialog open={Boolean(confirming)} onClose={() => setConfirming(null)}>
        <DialogContent>
          {confirming &&
            t('gameJokerConfirm', {
              joker: t(jokerLabels[confirming]),
              available: inventory[confirming].available,
            })}
          {confirming === 'hunterProximity' && (
            <Stack spacing={2} sx={{ mt: 2 }}>
              <Typography variant="body2" color="textSecondary">
                {t('gameJokerHunterProximityHint')}
              </Typography>
              {proximityDurations.length > 1 && (
                <TextField
                  select
                  label={t('gameJokerDuration')}
                  value={effectiveDuration(proximityDurations, confirmDuration) ?? ''}
                  onChange={(event) => setConfirmDuration(event.target.value)}
                >
                  {proximityDurations.map((seconds) => (
                    <MenuItem key={seconds} value={seconds}>
                      {durationText(t, seconds)}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(null)}>{t('gameDismiss')}</Button>
          <Button variant="contained" onClick={confirmUse}>
            {t('gameConfirm')}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
};

export default ParticipantGameView;

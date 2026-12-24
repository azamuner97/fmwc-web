import { Fragment, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import {
  Box,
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
  ListItemIcon,
  ListItemText,
  MenuItem,
  Snackbar,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { yellow } from '@mui/material/colors';
import { useCatch } from '../reactHelper';
import { snackBarDurationLongMs } from '../common/util/duration';
import fetchOrThrow from '../common/util/fetchOrThrow';
import {
  JOKER_REQUESTS,
  JOKER_TYPES,
  availableDurations,
  breakView,
  canCancelRequest,
  fakeStillAllowed,
  formatClock,
  effectiveDuration,
  heldJokerTypes,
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
  withPlannedBreaks,
} from './gameView';
import useGameTranslation from './useGameTranslation';
import useNow from './useNow';
import TimetableCard from './TimetableCard';
import ParticipantOverviewCard from './ParticipantOverviewCard';
import FakePlanDialog from './FakePlanDialog';
import BreakPlanDialog from './BreakPlanDialog';
import JokerIcon from './JokerIcon';
import { capitalized, durationLabel, requestStateColors } from './gameText';
import { ownTrackerId } from '../main/gameMap';

const jokerLabels = {
  hunterPositions: 'gameJokerHunterPositions',
  groupHunterPing: 'gameJokerGroupHunterPing',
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

// The joker of each request, for its icon.
const requestJokers = Object.fromEntries(
  Object.entries(JOKER_REQUESTS).map(([type, request]) => [request, type]),
);

/** What a joker used from the confirmation does; `recipients` is the session's rule for a group hunter ping. */
const jokerHint = (t, type, recipients) => {
  if (type === 'hunterProximity') return t('gameJokerHunterProximityHint');
  if (type === 'hunterPositions') return t('gameJokerHunterPositionsHint');
  return t(
    recipients === 'bothGroups'
      ? 'gameJokerGroupHunterPingBothHint'
      : 'gameJokerGroupHunterPingOwnHint',
  );
};

// A list row's joker icon.
const RowIcon = ({ type }) => (
  <ListItemIcon sx={{ minWidth: 36, color: 'inherit' }}>
    <JokerIcon type={type} />
  </ListItemIcon>
);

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

// What the member has of a joker, as small cards; a count of zero has none.
const countCards = [
  ['available', 'gameJokerAvailable', { bgcolor: 'success.main', color: 'success.contrastText' }],
  ['reserved', 'gameJokerReserved', { bgcolor: yellow[600], color: 'rgba(0, 0, 0, 0.87)' }],
  ['used', 'gameJokerUsed', {}],
];

// A blocked button looks disabled but still answers a tap with the reason.
const blockedButton = {
  boxShadow: 'none',
  bgcolor: 'action.disabledBackground',
  color: 'text.disabled',
  '&:hover, &:active': { boxShadow: 'none', bgcolor: 'action.disabledBackground' },
};

const JokersCard = ({ inventory, availability, onUse, busy }) => {
  const t = useGameTranslation();
  const [blocked, setBlocked] = useState({ open: false, text: '' });
  const types = heldJokerTypes(inventory);
  if (!types.length) return null;
  return (
    <Card variant="outlined">
      <CardContent sx={{ pb: 0 }}>
        <Typography variant="h6">{t('gameJokers')}</Typography>
      </CardContent>
      <List dense>
        {types.map((type) => {
          const { enabled, reason } = availability[type];
          return (
            <ListItem key={type} sx={{ gap: 1.5 }}>
              <JokerIcon type={type} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2">{t(jokerLabels[type])}</Typography>
                <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
                  {countCards
                    .filter(([name]) => inventory[type][name] > 0)
                    .map(([name, label, sx]) => (
                      <Chip
                        key={name}
                        size="small"
                        label={t(label, { count: inventory[type][name] })}
                        sx={sx}
                      />
                    ))}
                </Stack>
              </Box>
              <Button
                size="small"
                variant="contained"
                disabled={busy}
                aria-disabled={!enabled}
                sx={{ flexShrink: 0, ...(enabled ? {} : blockedButton) }}
                onClick={() =>
                  enabled ? onUse(type) : setBlocked({ open: true, text: t(reasonTexts[reason]) })
                }
              >
                {t('gameJokerUse')}
              </Button>
            </ListItem>
          );
        })}
      </List>
      <Snackbar
        open={blocked.open}
        autoHideDuration={snackBarDurationLongMs}
        onClose={() => setBlocked({ ...blocked, open: false })}
        message={blocked.text}
      />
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
    if (item.due) return t('gameBreakPlannedDue');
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
                <RowIcon type={item.type} />
                <ListItemText
                  primary={
                    <Stack
                      direction="row"
                      sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 1 }}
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
                  <RowIcon type={requestJokers[request.type]} />
                  <ListItemText
                    primary={
                      <Stack
                        direction="row"
                        sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 1 }}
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
 * A player's or supporter's own game: jokers, own timetable pings, reservations and plans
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
  const reservations = withPlannedBreaks(
    reservationsView(game.jokers, cancellableRequestIds, ownFakeRunTokens(status)),
    plannedBreaksView(status, requests, game.offsetMs, now, cancellableRequestIds),
  );
  const breakStatus = breakView(status.break, game.offsetMs, now);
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
        onUse={startJoker}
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
          {confirming && (
            <Stack spacing={2} sx={{ mt: 2 }}>
              <Typography variant="body2" color="textSecondary">
                {jokerHint(t, confirming, game.jokers?.groupHunterPingRecipients)}
              </Typography>
              {confirming === 'hunterProximity' && proximityDurations.length === 1 && (
                <Typography variant="body2">
                  {t('gameJokerDuration')}: {durationText(t, proximityDurations[0])}
                </Typography>
              )}
              {confirming === 'hunterProximity' && proximityDurations.length > 1 && (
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

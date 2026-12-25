import { Fragment, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Divider,
  Snackbar,
  Stack,
  Typography,
} from '@mui/material';
import { gameActions } from '../store';
import { snackBarDurationLongMs } from '../common/util/duration';
import fetchOrThrow from '../common/util/fetchOrThrow';
import {
  formatCountdown,
  gameMemberKey,
  participantOverviewView,
  requestGameSync,
} from './gameView';
import {
  amountText,
  countsStations,
  enterBlockedReason,
  entryLabel,
  leaveRequest,
  parseStations,
  stationsPreview,
  stationsRequest,
  transportErrorText,
  transportMembersView,
  transportTypeKey,
  transportView,
  validGameTransport,
} from './transportView';
import { blockedButton, nameWithGroup } from './gameText';
import useGameTranslation from './useGameTranslation';
import useNow from './useNow';
import TransportIcon from './TransportIcon';
import TransportEnterDialog from './TransportEnterDialog';
import TransportEntries, {
  StationsField,
  TransportEntryList,
  TransportPreview,
} from './TransportEntries';

// Without an answer for this long, the buttons are free again; a repeated tap makes no second entry.
const REQUEST_TIMEOUT_MS = 15000;

const blockedTexts = {
  stopped: 'gameReasonStopped',
  caught: 'gameReasonCaught',
};

const sendRequest = async ({ method, url, body }) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetchOrThrow(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Sends one request at a time: `send(request)` gives `{ ok }` or `{ ok: false, error }` with the reason as text.
 * The answer is the new state, which shows at once.
 */
const useTransportRequests = (game, membership) => {
  const dispatch = useDispatch();
  const t = useGameTranslation();
  const [busy, setBusy] = useState(false);
  // A second tap can come before the buttons are drawn as blocked.
  const sendingRef = useRef(false);

  const send = async (request) => {
    if (sendingRef.current) return { ok: false, error: null };
    sendingRef.current = true;
    setBusy(true);
    try {
      const transport = await sendRequest(request);
      if (validGameTransport(transport)) {
        dispatch(
          gameActions.refreshTransport({
            key: game.key,
            memberKey: gameMemberKey(membership),
            transport,
          }),
        );
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error: transportErrorText(t, error) };
    } finally {
      sendingRef.current = false;
      setBusy(false);
      requestGameSync();
    }
  };
  return { busy, send };
};

const overColor = (over) => (over ? 'error.main' : 'text.secondary');

const VisitLimit = ({ total }) => {
  const t = useGameTranslation();
  if (total.visitLimit === null) return null;
  return (
    <Typography variant="body2" color="textSecondary">
      {t('gameTransportPerVisit', { minutes: Math.floor(total.visitLimit / 60) })}
    </Typography>
  );
};

/** A type nobody is in: what is used and allowed, and "Enter". */
const TypeRow = ({ item, blocked, busy, onEnter, onBlocked }) => {
  const t = useGameTranslation();
  return (
    <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5, px: 2, py: 1 }}>
      <TransportIcon type={item.type} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography>{t(transportTypeKey(item.type))}</Typography>
        <Typography variant="body2" sx={{ color: overColor(item.total.exceeded) }}>
          {amountText(t, item.total.amount)}
        </Typography>
        <VisitLimit total={item.total} />
      </Box>
      <Button
        size="large"
        variant="contained"
        disabled={busy}
        aria-disabled={Boolean(blocked)}
        aria-label={`${t(transportTypeKey(item.type))}: ${t(
          item.type === 'building' ? 'gameTransportEnterBuilding' : 'gameTransportEnterRide',
        )}`}
        sx={{ flexShrink: 0, ...(blocked ? blockedButton : {}) }}
        onClick={() => (blocked ? onBlocked(blocked) : onEnter(item.type))}
      >
        {t(item.type === 'building' ? 'gameTransportEnterBuilding' : 'gameTransportEnterRide')}
      </Button>
    </Stack>
  );
};

/** What is left of the open entry's time, or why it does not tick. */
const timeText = (t, open) => {
  if (open.timeUp) return t('gameTransportTimeUp');
  if (open.leftSeconds === null) return null;
  const left = t('gameTransportLeft', { time: formatCountdown(open.leftSeconds * 1000) });
  return open.paused ? `${left} · ${t('gameTransportPaused')}` : left;
};

const storedStations = (entry) => (entry?.stations == null ? '' : String(entry.stations));

/** The open ride or visit: elapsed time, limit, stations (`text`), and leaving in one tap. */
const OpenEntry = ({ view, text, onText, blocked, busy, send, onChangeLine, onBlocked }) => {
  const t = useGameTranslation();
  const { open } = view;
  const [error, setError] = useState(null);
  const stations = parseStations(text);
  const changed = stations !== open.stations;
  const building = open.type === 'building';

  const submit = async (request) => {
    setError(null);
    const result = await send(request);
    if (result.ok) onText(null);
    else setError(result.error);
  };

  return (
    <Stack spacing={1.5} sx={{ px: 2, py: 1.5, bgcolor: 'action.hover' }}>
      <Stack direction="row" sx={{ alignItems: 'center', gap: 1.5 }}>
        <TransportIcon type={open.type} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 600 }}>{entryLabel(t, open)}</Typography>
          <Typography variant="body2" sx={{ color: overColor(open.over) }}>
            {[amountText(t, open.total.amount), timeText(t, open)].filter(Boolean).join(' · ')}
          </Typography>
          <VisitLimit total={open.total} />
        </Box>
        <Typography sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
          {formatCountdown(open.countedSeconds * 1000)}
        </Typography>
      </Stack>
      {countsStations(open.type) && (
        <>
          <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
            <StationsField
              label={t('gameTransportStations')}
              value={text}
              onChange={onText}
              color={open.stationsMissing ? 'warning' : undefined}
              focused={open.stationsMissing || undefined}
              sx={{ flex: 1 }}
            />
            {changed && (
              <Button
                size="large"
                variant="outlined"
                disabled={busy}
                onClick={() => submit(stationsRequest(open, stations))}
              >
                {t('sharedSave')}
              </Button>
            )}
          </Stack>
          {changed && <TransportPreview preview={stationsPreview(view, open, stations)} />}
        </>
      )}
      {error && (
        <Alert severity="error" onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      <Stack direction="row" sx={{ gap: 1 }}>
        {!building && open.active && (
          <Button
            size="large"
            variant="outlined"
            disabled={busy}
            aria-disabled={Boolean(blocked)}
            sx={{ flex: 1, ...(blocked ? blockedButton : {}) }}
            onClick={() => (blocked ? onBlocked(blocked) : onChangeLine())}
          >
            {t(countsStations(open.type) ? 'gameTransportChangeLine' : 'gameTransportNewRide')}
          </Button>
        )}
        <Button
          size="large"
          variant="contained"
          disabled={busy}
          sx={{ flex: 1 }}
          onClick={() => submit(leaveRequest(open, stations))}
        >
          {t(building ? 'gameTransportLeaveBuilding' : 'gameTransportLeaveRide')}
        </Button>
      </Stack>
    </Stack>
  );
};

/** A player's or supporter's own rides and visits: entering, leaving and the entries of this game. */
const ParticipantTransport = ({ game, membership }) => {
  const t = useGameTranslation();
  const now = useNow();
  const { busy, send } = useTransportRequests(game, membership);
  const [entering, setEntering] = useState(null);
  // The stations typed for the open entry and not saved yet; without them the field follows the stored number.
  const [draft, setDraft] = useState({ entryId: null, text: null });
  const [blockedNote, setBlockedNote] = useState({ open: false, text: '' });
  const view = transportView(game.transport, game.offsetMs, now);
  if (!view) return null;

  const { open } = view;
  const reason = enterBlockedReason({
    running: game.status?.running === true,
    caught: participantOverviewView(game.status?.status).some(
      (item) => item.memberId === membership.memberId && item.caught,
    ),
  });
  const blocked = reason ? t(blockedTexts[reason]) : null;
  const onBlocked = (text) => setBlockedNote({ open: true, text });
  const stationsText =
    draft.entryId === open?.id && draft.text !== null ? draft.text : storedStations(open);
  const others = view.types.filter((item) => item.type !== open?.type);

  return (
    <>
      {(open || others.length > 0) && (
        <Card variant="outlined">
          <CardContent sx={{ pb: 0 }}>
            <Typography variant="h6">{t('gameTransport')}</Typography>
          </CardContent>
          <Box sx={{ py: 1 }}>
            {open && (
              <OpenEntry
                key={open.id}
                view={view}
                blocked={blocked}
                busy={busy}
                send={send}
                text={stationsText}
                onText={(text) => setDraft({ entryId: open.id, text })}
                onChangeLine={() => setEntering(open.type)}
                onBlocked={onBlocked}
              />
            )}
            {others.map((item, index) => (
              <Fragment key={item.type}>
                {index > 0 && <Divider />}
                <TypeRow
                  item={item}
                  blocked={blocked}
                  busy={busy}
                  onEnter={setEntering}
                  onBlocked={onBlocked}
                />
              </Fragment>
            ))}
          </Box>
          <Snackbar
            open={blockedNote.open}
            autoHideDuration={snackBarDurationLongMs}
            onClose={() => setBlockedNote({ ...blockedNote, open: false })}
            message={blockedNote.text}
          />
        </Card>
      )}
      <TransportEntries view={view} busy={busy} send={send} />
      {entering && (
        <TransportEnterDialog
          view={view}
          type={entering}
          live={game.status?.status?.live}
          initialLeaveText={stationsText}
          blocked={blocked}
          busy={busy}
          send={send}
          onClose={() => setEntering(null)}
        />
      )}
    </>
  );
};

const MemberTransport = ({ member }) => {
  const t = useGameTranslation();
  const [expanded, setExpanded] = useState(false);
  const { open, entries, types } = member;
  return (
    <Box sx={{ px: 2, py: 1 }}>
      <Typography sx={{ fontWeight: 500 }}>
        {nameWithGroup(t, member.name, member.role, member.number)}
      </Typography>
      {open && (
        <Typography variant="body2" sx={{ color: open.over ? 'error.main' : 'info.main' }}>
          {[entryLabel(t, open), timeText(t, open)].filter(Boolean).join(' · ')}
        </Typography>
      )}
      {types.map((item) => (
        <Typography key={item.type} variant="body2" sx={{ color: overColor(item.total.exceeded) }}>
          {`${t(transportTypeKey(item.type))}: ${amountText(t, item.total.amount)}`}
        </Typography>
      ))}
      {entries.length > 0 && (
        <Button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded
            ? t('gameTransportHideEntries')
            : t('gameTransportShowEntries', { count: entries.length })}
        </Button>
      )}
      {expanded && <TransportEntryList entries={entries} />}
    </Box>
  );
};

/** Everyone's rides and visits, for spectators, without buttons to change them. */
const SpectatorTransport = ({ game }) => {
  const t = useGameTranslation();
  const now = useNow();
  const members = transportMembersView(game.transport, game.offsetMs, now);
  if (!members) return null;
  return (
    <Card variant="outlined">
      <CardContent sx={{ pb: 0 }}>
        <Typography variant="h6">{t('gameTransport')}</Typography>
      </CardContent>
      {members.map((member, index) => (
        <Fragment key={member.memberId}>
          {index > 0 && <Divider />}
          <MemberTransport member={member} />
        </Fragment>
      ))}
    </Card>
  );
};

/** Rides and buildings on the Game page; nothing while no type is active and there is no entry. */
const TransportCard = ({ game, membership }) =>
  membership.role === 'spectator' ? (
    <SpectatorTransport game={game} />
  ) : (
    <ParticipantTransport game={game} membership={membership} />
  );

export default TransportCard;

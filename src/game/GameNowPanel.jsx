import { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { Alert, Box, Button, Card, CardContent, Chip, Stack, Typography } from '@mui/material';
import AdjustIcon from '@mui/icons-material/Adjust';
import BlockIcon from '@mui/icons-material/Block';
import GpsOffIcon from '@mui/icons-material/GpsOff';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import PendingActionsIcon from '@mui/icons-material/PendingActions';
import ScheduleIcon from '@mui/icons-material/Schedule';
import SensorsIcon from '@mui/icons-material/Sensors';
import ShareLocationIcon from '@mui/icons-material/ShareLocation';
import SocialDistanceIcon from '@mui/icons-material/SocialDistance';
import TrackChangesIcon from '@mui/icons-material/TrackChanges';
import WrongLocationIcon from '@mui/icons-material/WrongLocation';
import {
  connectionState,
  formatClock,
  formatCountdown,
  gameMemberKey,
  holdsJokers,
  requestGameSync,
} from './gameView';
import { nowInfoText, nowRows, nowText } from './gameNow';
import { TRANSPORT_TYPES } from './transportView';
import JokerIcon from './JokerIcon';
import TransportIcon from './TransportIcon';
import useGameTranslation from './useGameTranslation';
import useNow from './useNow';

const stateSeverities = {
  running: 'success',
  stopped: 'warning',
  disconnected: 'error',
  loading: 'info',
  error: 'error',
};

const stateTexts = {
  running: 'gameStateRunning',
  stopped: 'gameStateStopped',
  disconnected: 'gameStateDisconnected',
  loading: 'gameStateLoading',
  error: 'gameStateError',
};

const rowSeverities = {
  grey: 'info',
  red: 'error',
  orange: 'warning',
  green: 'success',
  blue: 'info',
};

const icons = {
  caught: BlockIcon,
  speedhunt: TrackChangesIcon,
  live: SensorsIcon,
  outside: WrongLocationIcon,
  circle: AdjustIcon,
  close: SocialDistanceIcon,
  separated: LinkOffIcon,
  receiving: ShareLocationIcon,
  gps: GpsOffIcon,
  request: PendingActionsIcon,
};

// What a joker does has the joker's own icon.
const jokerIcons = {
  break: 'break',
  radar: 'hunterProximity',
  hunters: 'hunterPositions',
};

const denseAlert = {
  py: 0,
  px: 1.5,
  alignItems: 'center',
  '& .MuiAlert-icon': { py: 0.75, mr: 1.5 },
  '& .MuiAlert-message': { flex: 1, minWidth: 0, py: 0.75, overflowWrap: 'anywhere' },
  '& .MuiAlert-action': { alignSelf: 'center', pt: 0, pl: 1, mr: 0 },
};

// Caught has no severity of its own: a neutral outline.
const greyAlert = {
  borderColor: 'divider',
  color: 'text.primary',
  '& .MuiAlert-icon': { color: 'text.secondary' },
};

const visuallyHidden = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  m: '-1px',
  p: 0,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

// Rows whose appearance is announced to screen readers: new consequences and countdowns, and being caught.
const announced = (row) => row.severity !== 'green' && row.severity !== 'blue';

const RowIcon = ({ icon }) => {
  if (jokerIcons[icon]) return <JokerIcon type={jokerIcons[icon]} fontSize="inherit" />;
  if (TRANSPORT_TYPES.includes(icon)) return <TransportIcon type={icon} fontSize="inherit" />;
  const Icon = icons[icon] ?? ScheduleIcon;
  return <Icon fontSize="inherit" />;
};

const NowRow = ({ row }) => {
  const t = useGameTranslation();
  const { title, detail } = nowText(t, row);
  const severity = rowSeverities[row.severity];
  return (
    <Alert
      // A list item, not an alert: its countdown ticks, and new urgent rows are announced politely below.
      role="listitem"
      variant="outlined"
      severity={severity}
      icon={<RowIcon icon={row.icon} />}
      action={
        row.remainingMs !== null ? (
          <Chip
            size="small"
            variant="outlined"
            color={severity}
            label={row.remainingMs > 0 ? formatCountdown(row.remainingMs) : t('gameNowDue')}
            sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}
          />
        ) : null
      }
      sx={row.severity === 'grey' ? { ...denseAlert, ...greyAlert } : denseAlert}
    >
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {title}
      </Typography>
      {detail && <Typography variant="body2">{detail}</Typography>}
    </Alert>
  );
};

/**
 * The top of the Game page: whether the game runs and this page is current, then every state that is active
 * right now for the member (gameNow.js), most urgent first with a live countdown, and the info line.
 */
const GameNowPanel = ({ game, socket, membership }) => {
  const t = useGameTranslation();
  const now = useNow();
  const proximity = useSelector((state) => state.gameProximity);
  const [expanded, setExpanded] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const announcedRef = useRef(new Set());

  const error = game.statusError || game.error;
  const state = connectionState({
    socket,
    loaded: game.loaded,
    error,
    running: game.status?.running,
  });
  const role = membership?.role ?? null;
  const memberKey = gameMemberKey(membership);
  const { rows, visible, hidden, info } =
    game.loaded && membership
      ? nowRows({
          role,
          memberId: membership.memberId,
          status: game.status?.status,
          running: game.status?.running === true,
          offsetMs: game.offsetMs,
          now,
          // Only the circles read for this member (hunters and spectators read them).
          circles: memberKey && proximity.memberKey === memberKey ? proximity.circles : [],
          requests: game.requests,
          jokers: game.jokers,
          timetable: game.timetable,
          transport: game.transport,
          transportQueue: game.transportQueue,
        })
      : { rows: [], visible: [], hidden: 0, info: null };
  const shown = expanded ? rows : visible;

  // Announce each urgent row once when it appears (or changes its kind), not every countdown tick.
  const urgent = JSON.stringify(
    rows.filter(announced).map((row) => [`${row.id}:${row.title.key}`, nowText(t, row).title]),
  );
  useEffect(() => {
    const items = JSON.parse(urgent);
    const fresh = items.filter(([key]) => !announcedRef.current.has(key));
    announcedRef.current = new Set(items.map(([key]) => key));
    if (fresh.length) setAnnouncement(fresh.map(([, title]) => title).join('. '));
  }, [urgent]);

  return (
    <Card component="section" variant="outlined" aria-labelledby="game-now-heading">
      <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Stack
          direction="row"
          sx={{
            alignItems: 'baseline',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            columnGap: 1,
          }}
        >
          <Typography component="h2" variant="h6" id="game-now-heading">
            {t('gameNowTitle')}
          </Typography>
          {game.refreshedAt && (
            <Typography variant="caption" color="textSecondary">
              {t('gameUpdatedAt', {
                time: formatClock(new Date(game.refreshedAt).toISOString(), true),
              })}
            </Typography>
          )}
        </Stack>
        <Alert
          severity={stateSeverities[state]}
          sx={{ py: 0 }}
          action={
            state === 'error' ? (
              <Button color="inherit" size="small" onClick={() => requestGameSync()}>
                {t('gameRetry')}
              </Button>
            ) : null
          }
        >
          {t(stateTexts[state])}
        </Alert>
        {game.loaded && error && state !== 'disconnected' && (
          <Alert
            severity="warning"
            sx={{ py: 0 }}
            action={
              <Button color="inherit" size="small" onClick={() => requestGameSync()}>
                {t('gameRetry')}
              </Button>
            }
          >
            {t('gameRefreshFailed')}
          </Alert>
        )}
        {shown.length > 0 && (
          <Box
            role="list"
            aria-labelledby="game-now-heading"
            sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}
          >
            {shown.map((row) => (
              <NowRow key={row.id} row={row} />
            ))}
          </Box>
        )}
        {hidden > 0 && (
          <Box>
            <Button size="small" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? t('gameNowShowLess') : t('gameNowShowMore', { count: hidden })}
            </Button>
          </Box>
        )}
        {game.loaded && membership && !rows.length && (
          <Typography variant="body2" color="textSecondary">
            {t(holdsJokers(role) ? 'gameNowEmpty' : 'gameNowEmptySession')}
          </Typography>
        )}
        {info && (
          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: 'flex-start', color: 'text.secondary' }}
          >
            <ScheduleIcon fontSize="small" sx={{ mt: 0.125 }} />
            <Typography variant="body2" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
              {nowInfoText(t, info)}
            </Typography>
          </Stack>
        )}
        <Box role="status" aria-live="polite" sx={visuallyHidden}>
          {announcement}
        </Box>
      </CardContent>
    </Card>
  );
};

export default GameNowPanel;

import { useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material';
import {
  countsStations,
  entryLabel,
  leaveTime,
  parseStations,
  refusalText,
  stationsPreview,
} from './transportView';
import { queueNotes, tapText, transportQueue } from './transportQueue';
import useGameTranslation from './useGameTranslation';
import TransportEnterDialog, { TimeField, originalTime } from './TransportEnterDialog';
import { StationsDialog, StationsField, TransportPreview } from './TransportEntries';

const noticeKeys = {
  reset: 'gameTransportDiscardedReset',
  session: 'gameTransportDiscardedSession',
  account: 'gameTransportDiscardedAccount',
  differs: 'gameTransportDiffers',
  damaged: 'gameTransportDamaged',
};

/** Leaving once more at the time of a refused tap, which can be changed. */
const LeaveDialog = ({ view, entry, refused, busy, tap, onClose }) => {
  const t = useGameTranslation();
  const [original] = useState(() => originalTime(refused.leftAt));
  const [time, setTime] = useState(original.time);
  const [stationsText, setStationsText] = useState(
    String(refused.stations ?? entry.stations ?? ''),
  );
  const [error, setError] = useState(null);
  const stations = parseStations(stationsText);
  const building = entry.type === 'building';
  const { at, problem } = leaveTime(view, {
    id: entry.id,
    enteredAt: Date.parse(entry.enteredAt),
    time,
    original,
  });

  const leave = async () => {
    setError(null);
    const result = await tap({ kind: 'leave', entry, stations, leftAt: at, replaces: refused.id });
    if (result.ok) onClose();
    else setError(result.error);
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{entryLabel(t, entry)}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TimeField
            label={t(building ? 'gameTransportLeftBuilding' : 'gameTransportLeftRide')}
            value={time}
            onChange={setTime}
          />
          {countsStations(entry.type) && (
            <StationsField
              label={t('gameTransportStations')}
              value={stationsText}
              onChange={setStationsText}
            />
          )}
          {problem ? (
            <Alert severity="error">{refusalText(t, problem)}</Alert>
          ) : (
            stations !== entry.stations && (
              <TransportPreview
                preview={stationsPreview(view, entry, stations, { leaving: true })}
              />
            )
          )}
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button size="large" disabled={busy} onClick={onClose}>
          {t('gameDismiss')}
        </Button>
        <Button
          size="large"
          variant="contained"
          disabled={busy || Boolean(problem)}
          onClick={leave}
        >
          {t(building ? 'gameTransportLeaveBuilding' : 'gameTransportLeaveRide')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

/** The dialog that enters a refused tap again, filled in with its values. */
const AgainDialog = ({ view, refused, again, ...props }) => {
  if (again === 'enter') {
    return (
      <TransportEnterDialog
        view={view}
        type={refused.type}
        refused={refused}
        initialLeaveText={String(refused.leave?.stations ?? view.open?.stations ?? '')}
        blocked={null}
        {...props}
      />
    );
  }
  const entry = view.entries.find((item) => item.id === refused.entryId);
  if (!entry) return null;
  return again === 'leave' ? (
    <LeaveDialog view={view} entry={entry} refused={refused} {...props} />
  ) : (
    <StationsDialog
      view={view}
      entry={entry}
      initial={refused.stations}
      replaces={refused.id}
      {...props}
    />
  );
};

/**
 * What became of taps made without a connection: how many wait, which ones the server refused and why, and what was
 * discarded. Nothing goes away by itself except what was sent.
 */
const TransportQueueNotes = ({ queue, transport, view, now, busy, tap }) => {
  const t = useGameTranslation();
  const [againId, setAgainId] = useState(null);
  const notes = queueNotes(queue, transport, now);
  if (!notes) return null;
  const chosen = notes.refused.find(({ item }) => item.id === againId);
  const above = view?.open?.notSent && view.open.over;
  const automatic = view?.types.some(
    (item) => item.type === view.open?.type && item.onExceeded === 'automatic',
  );

  return (
    <Stack spacing={1}>
      {notes.waiting > 0 && (
        <Alert severity="info" role="status">
          <Typography variant="body2">
            {notes.waiting === 1
              ? t('gameTransportWaitingOne')
              : t('gameTransportWaiting', { count: notes.waiting })}
          </Typography>
          {above && automatic && (
            <Typography variant="body2">{t('gameTransportWaitingLive')}</Typography>
          )}
        </Alert>
      )}
      {notes.unsaved && <Alert severity="warning">{t('gameTransportUnsaved')}</Alert>}
      {notes.refused.map(({ item, again }) => (
        <Alert
          key={item.id}
          severity="error"
          sx={{ '& .MuiAlert-message': { flex: 1, minWidth: 0, overflowWrap: 'anywhere' } }}
        >
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            {t('gameTransportRefused', { tap: tapText(t, item) })}
          </Typography>
          <Typography variant="body2">{refusalText(t, item.refusal)}</Typography>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 1, mt: 1 }}>
            {again && view && (
              <Button
                size="large"
                variant="contained"
                disabled={busy}
                onClick={() => setAgainId(item.id)}
              >
                {t('gameTransportEnterAgain')}
              </Button>
            )}
            <Button
              size="large"
              variant="outlined"
              color="inherit"
              disabled={busy}
              onClick={() => transportQueue.discard(item.id)}
            >
              {t('gameTransportDiscard')}
            </Button>
          </Stack>
        </Alert>
      ))}
      {notes.held && (
        <Alert severity="info" role="status">
          {t('gameTransportHeld')}
        </Alert>
      )}
      {notes.notices.map((notice) => (
        <Alert
          key={notice.id}
          severity="warning"
          onClose={() => transportQueue.dismiss(notice.id)}
          sx={{ '& .MuiAlert-message': { minWidth: 0, overflowWrap: 'anywhere' } }}
        >
          {t(noticeKeys[notice.reason], {
            count: notice.count,
            taps: notice.taps.map((item) => tapText(t, item)).join('; '),
          })}
        </Alert>
      ))}
      {chosen?.again && view && (
        <AgainDialog
          key={chosen.item.id}
          view={view}
          refused={chosen.item}
          again={chosen.again}
          busy={busy}
          tap={tap}
          onClose={() => setAgainId(null)}
        />
      )}
    </Stack>
  );
};

export default TransportQueueNotes;

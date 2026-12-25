import { useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  TextField,
} from '@mui/material';
import {
  ENTER_TIMES,
  countsStations,
  enterPreview,
  enterRequest,
  enterTime,
  entryLabel,
  newClientKey,
  parseStations,
  refusalText,
  stationsPreview,
  transportTypeKey,
} from './transportView';
import { localDateTimeInput } from './gameView';
import { StationsField, TransportPreview } from './TransportEntries';
import useGameTranslation from './useGameTranslation';

const whenText = (t, when) => {
  if (when === 'now') return t('gameTransportNow');
  if (when === 'other') return t('gameTransportOtherTime');
  return t('gameTransportMinutesAgo', { minutes: when });
};

/**
 * One step to enter `type`: the stations, if known already, and when it started. An open entry (`view.open`) ends at
 * the same moment, also when it is a ride of the same type ("Change line"). `blocked` is why nothing can be entered
 * right now, as text; `initialLeaveText` the stations already typed for the open entry; `live` the person's own live
 * pings.
 */
const TransportEnterDialog = ({
  view,
  type,
  live,
  initialLeaveText,
  blocked,
  busy,
  send,
  onClose,
}) => {
  const t = useGameTranslation();
  // One key per dialog: sending the same tap twice makes one entry.
  const [clientKey] = useState(newClientKey);
  const [stationsText, setStationsText] = useState('');
  const [leaveText, setLeaveText] = useState(initialLeaveText);
  const [when, setWhen] = useState('now');
  const [time, setTime] = useState(() => localDateTimeInput(view.current).slice(11));
  const [error, setError] = useState(null);

  const leave = view.open;
  const leavesStations = Boolean(leave) && countsStations(leave.type);
  const stations = parseStations(stationsText);
  const leaveStations = parseStations(leaveText);
  const { at, problem } = enterTime(view, { when, time });
  const stationsLimited =
    view.types.find((item) => item.type === type)?.total.unit === 'stations' && stations === null;
  const building = type === 'building';

  const enter = async () => {
    setError(null);
    const result = await send(
      enterRequest({ type, stations, when, at, clientKey, leave, leaveStations }),
    );
    if (result.ok) onClose();
    else setError(result.error);
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t(transportTypeKey(type))}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {leave && (
            <Alert severity="info">
              {t('gameTransportEndsOther', { entry: entryLabel(t, leave) })}
            </Alert>
          )}
          {leavesStations && (
            <StationsField
              label={t('gameTransportStationsBefore')}
              value={leaveText}
              onChange={setLeaveText}
            />
          )}
          {leavesStations && leave.type !== type && leaveStations !== leave.stations && (
            <TransportPreview
              preview={stationsPreview(view, leave, leaveStations, { leaving: true })}
            />
          )}
          {countsStations(type) && (
            <StationsField
              label={t(leave?.type === type ? 'gameTransportStationsNew' : 'gameTransportOptional')}
              value={stationsText}
              onChange={setStationsText}
              helperText={stationsLimited ? t('gameTransportStationsLater') : undefined}
            />
          )}
          <TextField
            select
            label={t(building ? 'gameTransportEnteredBuilding' : 'gameTransportEnteredRide')}
            value={when}
            onChange={(event) => setWhen(event.target.value)}
          >
            {ENTER_TIMES.map((choice) => (
              <MenuItem key={choice} value={choice}>
                {whenText(t, choice)}
              </MenuItem>
            ))}
          </TextField>
          {when === 'other' && (
            <TextField
              type="time"
              label={t('gameTransportTime')}
              value={time}
              onChange={(event) => setTime(event.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          )}
          {problem ? (
            <Alert severity="error">{refusalText(t, problem)}</Alert>
          ) : (
            <TransportPreview
              preview={enterPreview(view, { type, stations, leaveStations, at, live })}
            />
          )}
          {blocked && <Alert severity="warning">{blocked}</Alert>}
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
          disabled={busy || Boolean(problem) || Boolean(blocked)}
          onClick={enter}
        >
          {t(building ? 'gameTransportEnterBuilding' : 'gameTransportEnterRide')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default TransportEnterDialog;

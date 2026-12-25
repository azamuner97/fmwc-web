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
  enterTime,
  entryLabel,
  leaveTime,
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

/** A time as the time field shows it, and with its seconds and its day. */
export const originalTime = (value) => {
  const at = Date.parse(value);
  return { time: localDateTimeInput(at).slice(11), at };
};

export const TimeField = ({ value, onChange, ...props }) => (
  <TextField
    type="time"
    value={value}
    onChange={(event) => onChange(event.target.value)}
    slotProps={{ inputLabel: { shrink: true } }}
    {...props}
  />
);

/**
 * One step to enter `type`: the stations, if known already, and when it started. An open entry (`view.open`) ends at
 * the same moment, also when it is a ride of the same type ("Change line"). `blocked` is why nothing can be entered
 * right now, as text; `initialLeaveText` the stations already typed for the open entry; `live` the person's own live
 * pings. A refused tap (`refused`, an item of the queue) is entered again with its values; if the person had left
 * already, as a finished entry that ends an open one only if the tap did.
 */
const TransportEnterDialog = ({
  view,
  type,
  live,
  initialLeaveText,
  blocked,
  busy,
  refused = null,
  tap,
  onClose,
}) => {
  const t = useGameTranslation();
  // One key per dialog: sending the same tap twice makes one entry.
  const [clientKey] = useState(newClientKey);
  const [stationsText, setStationsText] = useState(
    refused?.stations == null ? '' : String(refused.stations),
  );
  const [leaveText, setLeaveText] = useState(initialLeaveText);
  const [when, setWhen] = useState(refused ? 'other' : 'now');
  const [entered] = useState(() => (refused ? originalTime(refused.enteredAt) : null));
  const [time, setTime] = useState(
    () => entered?.time ?? localDateTimeInput(view.current).slice(11),
  );
  const [left] = useState(() => (refused?.leftAt ? originalTime(refused.leftAt) : null));
  const [leftText, setLeftText] = useState(left?.time ?? '');
  const [error, setError] = useState(null);

  const leave = !left || refused.leave?.entryId === view.open?.id ? view.open : null;
  const leavesStations = Boolean(leave) && countsStations(leave.type);
  const stations = parseStations(stationsText);
  const leaveStations = parseStations(leaveText);
  const start = enterTime(view, { when, time, original: entered });
  const end =
    left && !start.problem
      ? leaveTime(view, { enteredAt: start.at, time: leftText, original: left, leaving: leave })
      : null;
  const { at } = start;
  const problem = start.problem ?? end?.problem;
  const stationsLimited =
    view.types.find((item) => item.type === type)?.total.unit === 'stations' && stations === null;
  const building = type === 'building';

  const enter = async () => {
    setError(null);
    const result = await tap({
      kind: 'enter',
      type,
      stations,
      now: when === 'now',
      enteredAt: at,
      leftAt: end?.at,
      clientKey,
      leave,
      leaveStations,
      replaces: refused?.id,
    });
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
            <TimeField label={t('gameTransportTime')} value={time} onChange={setTime} />
          )}
          {left && (
            <TimeField
              label={t(building ? 'gameTransportLeftBuilding' : 'gameTransportLeftRide')}
              value={leftText}
              onChange={setLeftText}
            />
          )}
          {problem ? (
            <Alert severity="error">{refusalText(t, problem)}</Alert>
          ) : (
            <TransportPreview
              preview={enterPreview(view, {
                type,
                stations,
                leaveStations,
                at,
                leftAt: end?.at ?? null,
                leaves: Boolean(leave),
                live,
              })}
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

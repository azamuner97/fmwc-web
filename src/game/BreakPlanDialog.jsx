import { useState } from 'react';
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { breakRequest, effectiveDuration, localDateTimeInput, requestedDuration } from './gameView';
import { durationLabel } from './gameText';
import useGameTranslation from './useGameTranslation';

// A planned break opens with this start, so the member only adjusts it.
const DEFAULT_LEAD_MS = 30 * 60 * 1000;

/**
 * Chooses when a break starts: now, or at a planned time. There is no limit on the planned time; one that
 * has passed when the request runs starts the break at once. When the member holds jokers of several durations
 * (`durations`, seconds), they also choose the break's length; with one duration the server uses it.
 */
const BreakPlanDialog = ({
  available,
  durations = [],
  nowAvailability,
  reasonText,
  serverNowMs,
  onClose,
  onSubmit,
}) => {
  const t = useGameTranslation();
  const [when, setWhen] = useState(nowAvailability.enabled ? 'now' : 'later');
  const [time, setTime] = useState(() => localDateTimeInput(serverNowMs + DEFAULT_LEAD_MS));
  const [duration, setDuration] = useState(durations[0] ?? null);
  // The jokers can change while the dialog is open: a choice that is gone falls back to the first one.
  const chosen = effectiveDuration(durations, duration);
  const request = breakRequest({
    when,
    time,
    durationSeconds: requestedDuration(durations, chosen),
  });

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('gameBreakPlanTitle')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <RadioGroup value={when} onChange={(event) => setWhen(event.target.value)}>
            <FormControlLabel
              value="now"
              control={<Radio />}
              disabled={!nowAvailability.enabled}
              label={
                nowAvailability.enabled
                  ? t('gameBreakNow')
                  : `${t('gameBreakNow')} (${reasonText(nowAvailability.reason)})`
              }
            />
            <FormControlLabel value="later" control={<Radio />} label={t('gameBreakLater')} />
          </RadioGroup>
          {when === 'later' && (
            <TextField
              type="datetime-local"
              label={t('gameBreakStartsAt')}
              value={time}
              onChange={(event) => setTime(event.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          )}
          {durations.length === 1 && (
            <Typography>
              {t('gameJokerDuration')}: {durationLabel(t, chosen)}
            </Typography>
          )}
          {durations.length > 1 && (
            <TextField
              select
              label={t('gameJokerDuration')}
              value={chosen}
              onChange={(event) => setDuration(event.target.value)}
            >
              {durations.map((seconds) => (
                <MenuItem key={seconds} value={seconds}>
                  {durationLabel(t, seconds)}
                </MenuItem>
              ))}
            </TextField>
          )}
          <Typography variant="caption" color="textSecondary">
            {t(when === 'later' ? 'gameBreakLaterHint' : 'gameBreakNowHint', { available })}
          </Typography>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('gameDismiss')}</Button>
        <Button variant="contained" disabled={!request} onClick={() => onSubmit(request)}>
          {t(when === 'later' ? 'gameBreakPlan' : 'gameBreakTake')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default BreakPlanDialog;

import { Fragment, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import {
  amountText,
  amountView,
  countsStations,
  entryLabel,
  parseStations,
  previewText,
  stationsInput,
  stationsPreview,
} from './transportView';
import useGameTranslation from './useGameTranslation';
import TransportIcon from './TransportIcon';

// The newest entries; the rest is behind "N more".
const ENTRIES_SHOWN = 5;

/** A number of stations, with the phone's number pad; `value` is the text in the field. */
export const StationsField = ({ value, onChange, ...props }) => (
  <TextField
    value={value}
    onChange={(event) => onChange(stationsInput(event.target.value))}
    slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'off' } }}
    {...props}
  />
);

/** What an input would make of the limit: plain within it, a warning above it. */
export const TransportPreview = ({ preview }) => {
  const t = useGameTranslation();
  const text = previewText(t, preview);
  if (!text) return null;
  return preview.exceeded ? (
    <Alert severity="warning">{text}</Alert>
  ) : (
    <Typography variant="body2">{text}</Typography>
  );
};

const entryDetails = (t, entry) =>
  [
    entry.stations !== null
      ? amountText(t, { unit: 'stations', used: entry.stations, allowed: null })
      : null,
    amountText(
      t,
      amountView({ unit: 'minutes', used: entry.countedSeconds, allowed: null, exceeded: false }),
    ),
    entry.addedByOperator ? t('gameTransportAddedByOperator') : null,
    entry.changedBy ? t('gameTransportChangedBy', { name: entry.changedBy }) : null,
  ]
    .filter(Boolean)
    .join(' · ');

/** Entries, newest first; `onEdit` offers to change the stations of a ride by public transport. */
export const TransportEntryList = ({ entries, busy, onEdit }) => {
  const t = useGameTranslation();
  const [expanded, setExpanded] = useState(false);
  const hidden = entries.length - ENTRIES_SHOWN;
  return (
    <>
      <List dense>
        {(expanded ? entries : entries.slice(0, ENTRIES_SHOWN)).map((entry, index) => {
          const editable = Boolean(onEdit) && countsStations(entry.type);
          return (
            <Fragment key={entry.ref}>
              {index > 0 && <Divider component="li" />}
              <ListItem sx={{ gap: 1 }}>
                <ListItemIcon sx={{ minWidth: 28, color: 'inherit' }}>
                  <TransportIcon type={entry.type} />
                </ListItemIcon>
                <ListItemText
                  sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
                  primary={
                    <Stack
                      direction="row"
                      sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 0.5 }}
                    >
                      <span>{entryLabel(t, entry)}</span>
                      {entry.over && (
                        <Chip size="small" color="error" label={t('gameTransportOverLimit')} />
                      )}
                      {entry.stationsMissing && (
                        <Chip
                          size="small"
                          color="warning"
                          label={t('gameTransportStationsMissing')}
                        />
                      )}
                      {entry.notSent && (
                        <Chip size="small" variant="outlined" label={t('gameTransportNotSent')} />
                      )}
                    </Stack>
                  }
                  secondary={entryDetails(t, entry)}
                />
                {editable && (
                  <Button
                    size="large"
                    variant={entry.stationsMissing ? 'contained' : 'text'}
                    disabled={busy}
                    sx={{ flexShrink: 0 }}
                    onClick={() => onEdit(entry)}
                  >
                    {t(entry.stationsMissing ? 'gameTransportAddStations' : 'gameTransportEdit')}
                  </Button>
                )}
              </ListItem>
            </Fragment>
          );
        })}
      </List>
      {hidden > 0 && (
        <Box sx={{ px: 2, pb: 1 }}>
          <Button aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
            {expanded ? t('gameNowShowLess') : t('gameNowShowMore', { count: hidden })}
          </Button>
        </Box>
      )}
    </>
  );
};

/**
 * Changes the stations of an entry; for a refused tap entered again, `initial` is its number and `replaces` its ID in
 * the queue.
 */
export const StationsDialog = ({
  view,
  entry,
  initial = entry.stations,
  replaces,
  busy,
  tap,
  onClose,
}) => {
  const t = useGameTranslation();
  const [text, setText] = useState(initial === null ? '' : String(initial));
  const [error, setError] = useState(null);
  const stations = parseStations(text);

  const save = async () => {
    setError(null);
    const result = await tap({ kind: 'stations', entry, stations, replaces });
    if (result.ok) onClose();
    else setError(result.error);
  };

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{entryLabel(t, entry)}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <StationsField
            autoFocus
            label={t('gameTransportStations')}
            value={text}
            onChange={setText}
          />
          <TransportPreview preview={stationsPreview(view, entry, stations)} />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button size="large" disabled={busy} onClick={onClose}>
          {t('gameDismiss')}
        </Button>
        <Button size="large" variant="contained" disabled={busy} onClick={save}>
          {t('sharedSave')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

/** The member's own rides and visits of this game; only the stations can be changed here. */
const TransportEntries = ({ view, busy, tap }) => {
  const t = useGameTranslation();
  const [editingRef, setEditingRef] = useState(null);
  // An entry the operator deletes meanwhile closes the dialog.
  const editing = view.entries.find((entry) => entry.ref === editingRef);
  if (!view.entries.length) return null;
  return (
    <Card variant="outlined">
      <CardContent sx={{ pb: 0 }}>
        <Typography variant="h6">{t('gameTransportMyEntries')}</Typography>
      </CardContent>
      <TransportEntryList
        entries={view.entries}
        busy={busy}
        onEdit={(entry) => setEditingRef(entry.ref)}
      />
      {editing && (
        <StationsDialog
          key={editing.ref}
          view={view}
          entry={editing}
          busy={busy}
          tap={tap}
          onClose={() => setEditingRef(null)}
        />
      )}
    </Card>
  );
};

export default TransportEntries;

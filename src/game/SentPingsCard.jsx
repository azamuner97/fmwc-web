import { Fragment, useEffect, useId, useRef } from 'react';
import { useDispatch } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Divider,
  List,
  ListItem,
  ListItemButton,
  ListItemText,
  Stack,
  Typography,
} from '@mui/material';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { devicesActions } from '../store';
import { capitalized, pingStateColors } from './gameText';
import { formatDayClock } from './gameView';
import { sentEntryTimeText, sentKindText, sentRows } from './sentPings';
import { sentPings } from './sentPingsStore';
import SentPingsInfo from './SentPingsInfo';
import SentPlaceText from './SentPlaceText';
import useGameTranslation from './useGameTranslation';
import useSentPings from './useSentPings';

const RowTitle = ({ time, kind, children }) => (
  <Stack
    component="span"
    direction="row"
    sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 1 }}
  >
    <span>
      {time} · {kind}
    </span>
    {children}
  </Stack>
);

const PlaceButton = ({ place, title, onShow }) => {
  const t = useGameTranslation();
  return (
    <ListItemButton onClick={onShow} title={t('gameSentShowOnMap')}>
      <ListItemText
        disableTypography
        primary={
          title && (
            <Typography component="span" variant="body2" sx={{ display: 'block' }}>
              {title}
            </Typography>
          )
        }
        secondary={<SentPlaceText place={place} />}
      />
      <PlaceOutlinedIcon fontSize="small" color="action" />
    </ListItemButton>
  );
};

const SentRow = ({ entry, now, onShow }) => {
  const t = useGameTranslation();
  const title = (
    <RowTitle time={sentEntryTimeText(t, entry, now)} kind={sentKindText(t, entry.kind)} />
  );
  const show = (place) => () => onShow({ kind: entry.kind, ...place });
  if (entry.places.length === 1) {
    const [place] = entry.places;
    return (
      <ListItem disablePadding>
        <PlaceButton place={place} title={title} onShow={show(place)} />
      </ListItem>
    );
  }
  // The groups received different places.
  return (
    <ListItem disablePadding sx={{ display: 'block' }}>
      <Typography variant="body2" sx={{ px: 2, pt: 1 }}>
        {title}
      </Typography>
      {entry.places.map((place) => (
        <PlaceButton key={place.audiences.join()} place={place} onShow={show(place)} />
      ))}
    </ListItem>
  );
};

/** A timetable ping that was not sent, with its state. */
const NotSentRow = ({ ping, now }) => {
  const t = useGameTranslation();
  return (
    <ListItem sx={{ opacity: 0.7 }}>
      <Typography component="span" variant="body2">
        <RowTitle time={formatDayClock(ping.scheduledAt, now)} kind={sentKindText(t, 'silenthunt')}>
          <Chip
            component="span"
            size="small"
            color={pingStateColors[ping.state] || 'default'}
            label={t(`gamePingState${capitalized(ping.state)}`)}
          />
        </RowTitle>
      </Typography>
    </ListItem>
  );
};

/**
 * A player's or supporter's own pings that other groups received, newest first, and between them their timetable
 * pings that were not sent (`pings` of timetableView). A tap shows the place on the live map.
 */
const SentPingsCard = ({ pings, now }) => {
  const t = useGameTranslation();
  const titleId = useId();
  const navigate = useNavigate();
  const location = useLocation();
  const dispatch = useDispatch();
  const { data, failed, failedMore, busyMore } = useSentPings();
  const cardRef = useRef(null);
  // Back from the map, the page opens where it was left.
  const returnedRef = useRef(location.state?.sentPings === true);
  const loaded = Boolean(data);

  useEffect(() => {
    if (loaded && returnedRef.current) {
      returnedRef.current = false;
      cardRef.current.scrollIntoView();
    }
  }, [loaded]);

  const onShow = (ping) => {
    dispatch(devicesActions.selectId(null));
    sentPings.focus(ping);
    navigate(location, { replace: true, state: { sentPings: true } });
    navigate('/');
  };

  const rows = data ? sentRows(data, pings) : [];
  return (
    <Card ref={cardRef} component="section" aria-labelledby={titleId} variant="outlined">
      <CardContent sx={{ '&:last-child': { pb: data && !rows.length ? 2 : 0 } }}>
        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
          <Typography id={titleId} component="h2" variant="h6">
            {t('gameSentTitle')}
          </Typography>
          <SentPingsInfo />
        </Stack>
        {failed && (
          <Alert
            severity={data ? 'warning' : 'error'}
            sx={{ my: 1 }}
            action={
              <Button color="inherit" size="small" onClick={sentPings.refresh}>
                {t('gameRetry')}
              </Button>
            }
          >
            {t(data ? 'gameRefreshFailed' : 'gameSentUnavailable')}
          </Alert>
        )}
        {!data && !failed && (
          <Typography role="status" color="textSecondary" sx={{ pb: 2 }}>
            {t('gameSentLoading')}
          </Typography>
        )}
        {data && !rows.length && (
          <Typography color="textSecondary">{t('gameSentEmpty')}</Typography>
        )}
      </CardContent>
      {rows.length > 0 && (
        <List dense>
          {rows.map((row, index) => (
            <Fragment key={row.key}>
              {index > 0 && <Divider component="li" />}
              {row.entry ? (
                <SentRow entry={row.entry} now={now} onShow={onShow} />
              ) : (
                <NotSentRow ping={row.ping} now={now} />
              )}
            </Fragment>
          ))}
        </List>
      )}
      {data?.cursor && (
        <Box sx={{ px: 2, py: 1, borderTop: 1, borderColor: 'divider' }}>
          {failedMore && (
            <Typography role="alert" variant="body2" color="error">
              {t('gameSentUnavailable')}
            </Typography>
          )}
          <Button size="small" disabled={busyMore} onClick={sentPings.loadMore}>
            {t('gameSentMore')}
          </Button>
        </Box>
      )}
    </Card>
  );
};

export default SentPingsCard;

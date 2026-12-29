import { Box, Button, Card, IconButton, Stack, Typography } from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import MarkerCard from '../common/components/MarkerCard';
import SentPingsInfo from '../game/SentPingsInfo';
import SentPlaceText from '../game/SentPlaceText';
import { formatDayClock } from '../game/gameView';
import { sentKindText } from '../game/sentPings';
import useGameTranslation from '../game/useGameTranslation';

/** What a tapped marker of the own sent pings is, where the status card of a device would be. */
const SentPingsPanel = ({ pings, onClose, onBack, desktopPadding = '0px', bottomOffset = 0 }) => {
  const t = useGameTranslation();
  return (
    <Box
      sx={(theme) => ({
        position: 'fixed',
        zIndex: 5,
        left: '50%',
        bottom: `calc(${theme.spacing(3)} + ${theme.dimensions.bottomBarHeight}px + ${bottomOffset}px)`,
        transform: 'translateX(-50%)',
        [theme.breakpoints.up('md')]: {
          left: `calc(50% + ${desktopPadding} / 2)`,
          bottom: `calc(${theme.spacing(3)} + ${bottomOffset}px)`,
        },
      })}
    >
      <Card
        elevation={3}
        sx={(theme) => ({
          width: theme.dimensions.popupMaxWidth,
          maxHeight: theme.dimensions.cardContentMaxHeight,
          overflow: 'auto',
          p: 1.5,
        })}
      >
        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5 }}>
          <MarkerCard card="sent" />
          <SentPingsInfo />
          <IconButton
            size="small"
            aria-label={t('gameSentClose')}
            onClick={onClose}
            sx={{ ml: 'auto' }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Stack>
        {pings.map((ping) => (
          <Box key={`${ping.audiences.join()} ${ping.sentAt}`} sx={{ mt: 1 }}>
            <Typography variant="body2">
              {formatDayClock(ping.sentAt)} · {sentKindText(t, ping.kind)}
            </Typography>
            <SentPlaceText place={ping} />
          </Box>
        ))}
        {onBack && (
          <Button size="small" onClick={onBack} sx={{ mt: 1, ml: -0.5 }}>
            {t('gameSentBack')}
          </Button>
        )}
      </Card>
    </Box>
  );
};

export default SentPingsPanel;

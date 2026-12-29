import { Chip } from '@mui/material';
import useGameTranslation from '../../game/useGameTranslation';
import { markerCards } from '../../map/markerCards';

/** A coloured card that says what a marker is; `card` is a key of markerCards, `values` fill its text. */
const MarkerCard = ({ card, values, sx }) => {
  const t = useGameTranslation();
  const style = markerCards[card];
  if (!style) return null;
  return (
    <Chip
      size="small"
      label={t(style.text, values)}
      sx={{ height: 20, bgcolor: style.color, color: '#fff', fontWeight: 600, ...sx }}
    />
  );
};

export default MarkerCard;

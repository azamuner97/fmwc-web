import { Chip, Stack, Typography } from '@mui/material';
import { sentAgeText, sentAudienceText } from './sentPings';
import useGameTranslation from './useGameTranslation';

/** Who received one place of a ping, whether it was a fake, and the age of a location that was old. */
const SentPlaceText = ({ place }) => {
  const t = useGameTranslation();
  const age = sentAgeText(t, place);
  return (
    <>
      <Stack
        component="span"
        direction="row"
        sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 1 }}
      >
        <Typography component="span" variant="body2" color="textSecondary">
          {t('gameSentTo', { audiences: sentAudienceText(t, place.audiences) })}
        </Typography>
        {place.fake && (
          <Chip component="span" size="small" variant="outlined" label={t('gameSentFake')} />
        )}
      </Stack>
      {age && (
        <Typography
          component="span"
          variant="body2"
          color="textSecondary"
          sx={{ display: 'block' }}
        >
          {age}
        </Typography>
      )}
    </>
  );
};

export default SentPlaceText;

import { useState } from 'react';
import { IconButton, Popover, Typography } from '@mui/material';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import useGameTranslation from './useGameTranslation';

/** The ⓘ of the own sent pings: the same words for everybody, at any time. */
const SentPingsInfo = () => {
  const t = useGameTranslation();
  const [anchor, setAnchor] = useState(null);
  return (
    <>
      <IconButton
        size="small"
        aria-label={t('gameSentInfoShow')}
        onClick={(event) => setAnchor(event.currentTarget)}
      >
        <InfoOutlinedIcon fontSize="small" />
      </IconButton>
      <Popover
        open={Boolean(anchor)}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        transformOrigin={{ vertical: 'top', horizontal: 'center' }}
      >
        <Typography variant="body2" sx={{ p: 2, maxWidth: 280 }}>
          {t('gameSentInfo')}
        </Typography>
      </Popover>
    </>
  );
};

export default SentPingsInfo;

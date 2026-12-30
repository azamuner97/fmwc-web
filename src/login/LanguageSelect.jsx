import { FormControl, MenuItem, Select } from '@mui/material';
import CountryFlag from 'react-country-flag';
import { useSelector } from 'react-redux';
import { makeStyles } from 'tss-react/mui';
import { useLocalization } from '../common/components/LocalizationProvider';

const useStyles = makeStyles()((theme) => ({
  flag: {
    marginRight: theme.spacing(1),
  },
}));

/** The language of this device; nothing if the server fixes it. */
const LanguageSelect = () => {
  const { classes } = useStyles();
  const { languages, language, setLocalLanguage } = useLocalization();
  const enabled = useSelector((state) => {
    const { attributes } = state.session.server;
    return !attributes.language && !attributes['ui.disableLoginLanguage'];
  });
  if (!enabled) return null;
  return (
    <FormControl>
      <Select value={language} onChange={(event) => setLocalLanguage(event.target.value)}>
        {Object.entries(languages).map(([code, { country, name }]) => (
          <MenuItem key={code} value={code}>
            <span className={classes.flag}>
              <CountryFlag countryCode={country} svg />
            </span>
            {name}
          </MenuItem>
        ))}
      </Select>
    </FormControl>
  );
};

export default LanguageSelect;

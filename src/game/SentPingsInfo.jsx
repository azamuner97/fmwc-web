import InfoPopover from './InfoPopover';
import useGameTranslation from './useGameTranslation';

/** The ⓘ of the own sent pings: the same words for everybody, at any time. */
const SentPingsInfo = () => {
  const t = useGameTranslation();
  return <InfoPopover label={t('gameSentInfoShow')} text={t('gameSentInfo')} />;
};

export default SentPingsInfo;

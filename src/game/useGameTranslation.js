import { useMemo } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { useTranslation } from '../common/components/LocalizationProvider';
import en from '../resources/l10n/en.json';
import { gameTranslator } from './gameText';
import { selectGameGroups } from './gameView';

/**
 * Game texts exist in English and German; other languages fall back to English. The session's group names fill
 * the role placeholders ({hunters}, {players}, {supporters}).
 */
const useGameTranslation = () => {
  const t = useTranslation();
  const groups = useSelector(selectGameGroups, shallowEqual);
  return useMemo(() => gameTranslator((key) => t(key) ?? en[key] ?? key, groups), [t, groups]);
};

export default useGameTranslation;

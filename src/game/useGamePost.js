import apiFetch from '../common/util/apiFetch';
import { useLocalization } from '../common/components/LocalizationProvider';
import { refusalText } from './gameText';

/** Posts to a game endpoint; a refusal becomes an error that gives the server's reason in the app's language. */
const useGamePost = () => {
  const { language } = useLocalization();
  return async (url, body = {}) => {
    const response = await apiFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw Object.assign(new Error(refusalText(await response.text(), language)), {
        status: response.status,
      });
    }
  };
};

export default useGamePost;

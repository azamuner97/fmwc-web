import { useEffect, useState } from 'react';
import { Alert } from '@mui/material';
import { useDispatch, useSelector } from 'react-redux';
import { sessionActions } from './store';
import Loader from './common/components/Loader';
import { useTranslation } from './common/components/LocalizationProvider';
import fetchOrThrow from './common/util/fetchOrThrow';

const RETRY_MS = 3000;

/** Nothing works without the server's settings, so they are asked for until they are there. */
const ServerProvider = ({ children }) => {
  const dispatch = useDispatch();
  const t = useTranslation();

  const initialized = useSelector((state) => !!state.session.server);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (initialized) return undefined;
    const controller = new AbortController();
    let timer = null;
    const load = async () => {
      try {
        const response = await fetchOrThrow('/api/server', { signal: controller.signal });
        const server = await response.json();
        if (!controller.signal.aborted) dispatch(sessionActions.updateServer(server));
      } catch {
        if (!controller.signal.aborted) timer = setTimeout(() => setAttempt(attempt + 1), RETRY_MS);
      }
    };
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [initialized, attempt, dispatch]);

  if (!initialized) {
    return (
      <>
        <Loader />
        {attempt > 0 && <Alert severity="warning">{t('gameServerUnreachable')}</Alert>}
      </>
    );
  }
  return children;
};

export default ServerProvider;

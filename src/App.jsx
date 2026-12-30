import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Alert, useMediaQuery, useTheme } from '@mui/material';
import { makeStyles } from 'tss-react/mui';
import BottomMenu from './common/components/BottomMenu';
import SocketController from './SocketController';
import CachingController from './CachingController';
import { useCatch, useAsyncTask } from './reactHelper';
import { errorsActions, sessionActions } from './store';
import MotionController from './main/MotionController';
import TermsDialog from './common/components/TermsDialog';
import Loader from './common/components/Loader';
import { listenUnauthorized } from './common/util/apiFetch';
import fetchOrThrow from './common/util/fetchOrThrow';
import { readSession } from './common/util/session';
import NoGamePage from './game/NoGamePage';
import { needsGame, selectGameScreen } from './game/gameScreen';
import SpeedhuntAlert from './game/SpeedhuntAlert';
import useGameMembership from './game/useGameMembership';
import useGameTranslation from './game/useGameTranslation';

const SESSION_RETRY_MS = 5000;

const useStyles = makeStyles()(() => ({
  page: {
    flexGrow: 1,
    minHeight: 0,
    overflow: 'auto',
  },
  menu: {
    zIndex: 4,
    '@media print': {
      display: 'none',
    },
  },
}));

const App = () => {
  const { classes } = useStyles();
  const theme = useTheme();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const t = useGameTranslation();

  const desktop = useMediaQuery(theme.breakpoints.up('md'));

  const newServer = useSelector((state) => state.session.server.newServer);
  const termsUrl = useSelector((state) => state.session.server.attributes.termsUrl);
  const user = useSelector((state) => state.session.user);
  const userId = user?.id;
  const screen = useSelector(selectGameScreen);
  const showGameData = screen === 'game' || screen === 'operator';
  // Counts the attempts to learn who is signed in while the server does not answer.
  const [attempt, setAttempt] = useState(0);
  // Administrators and game members (from /api/game-status) see the anonymous speedhunt banner.
  const membership = useGameMembership();
  const speedhuntAccount = user?.administrator
    ? `admin:${user.id}`
    : membership &&
      JSON.stringify([membership.userId, membership.gameSessionId, membership.memberId]);

  const acceptTerms = useCatch(async () => {
    const response = await fetchOrThrow(`/api/users/${user.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...user, attributes: { ...user.attributes, termsAccepted: true } }),
    });
    dispatch(sessionActions.updateUser(await response.json()));
  });

  useAsyncTask(
    async ({ signal }) => {
      if (!user) {
        let current;
        try {
          current = await readSession({ signal });
        } catch (error) {
          if (signal.aborted) throw error;
          const timer = setTimeout(() => setAttempt(attempt + 1), SESSION_RETRY_MS);
          return () => clearTimeout(timer);
        }
        if (signal.aborted) return null;
        if (current) {
          setAttempt(0);
          dispatch(sessionActions.updateUser(current));
        } else {
          // A page that lost its sign-in may be on the login page already; coming back there would look like a failure.
          if (window.location.pathname !== '/login') {
            window.sessionStorage.setItem(
              'postLogin',
              window.location.pathname + window.location.search,
            );
          }
          navigate(newServer ? '/register' : '/login', { replace: true });
        }
      }
      return null;
    },
    [user, attempt, dispatch, navigate, newServer],
  );

  // Any 401 can mean that the sign-in has ended: expired, blocked or after a new password. The server is asked once;
  // without a session the task above leads to the login page.
  useEffect(() => {
    if (!userId) return undefined;
    const controller = new AbortController();
    let asking = false;
    const stop = listenUnauthorized(async () => {
      if (asking) return;
      asking = true;
      try {
        const current = await readSession({ signal: controller.signal });
        if (!controller.signal.aborted && current?.id !== userId) {
          dispatch(errorsActions.clear());
          dispatch(sessionActions.updateUser(current));
        }
      } catch {
        // Without an answer the person stays signed in; the next 401 asks again.
      } finally {
        asking = false;
      }
    });
    return () => {
      controller.abort();
      stop();
    };
  }, [userId, dispatch]);

  if (user == null) {
    return (
      <>
        <Loader />
        {attempt > 0 && <Alert severity="warning">{t('gameServerUnreachable')}</Alert>}
      </>
    );
  }
  if (termsUrl && !user.attributes.termsAccepted) {
    return <TermsDialog open onCancel={() => navigate('/login')} onAccept={() => acceptTerms()} />;
  }
  return (
    <>
      <SocketController />
      <CachingController />
      <MotionController />
      {speedhuntAccount && <SpeedhuntAlert key={speedhuntAccount} />}
      <div className={classes.page}>
        {showGameData || !needsGame(pathname) ? <Outlet /> : <NoGamePage screen={screen} />}
      </div>
      {!desktop && (
        <div className={classes.menu}>
          <BottomMenu />
        </div>
      )}
    </>
  );
};

export default App;

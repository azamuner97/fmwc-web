import { useEffect, useState } from 'react';
import { Alert, Button, TextField, Typography, useMediaQuery, useTheme } from '@mui/material';
import { useDispatch, useSelector } from 'react-redux';
import { useLocation, useNavigate } from 'react-router-dom';
import { makeStyles } from 'tss-react/mui';
import { sessionActions } from '../store';
import Loader from '../common/components/Loader';
import { generateLoginToken, nativeEnvironment } from '../common/components/NativeInterface';
import PasswordField from '../common/components/PasswordField';
import { useTranslation } from '../common/components/LocalizationProvider';
import { readSession } from '../common/util/session';
import usePersistedState from '../common/util/usePersistedState';
import useSignOut from '../common/util/useSignOut';
import InfoPopover from '../game/InfoPopover';
import useGameTranslation from '../game/useGameTranslation';
import LanguageSelect from './LanguageSelect';
import LoginLayout from './LoginLayout';
import LogoImage from './LogoImage';
import {
  acceptance,
  appOffer,
  askInvitation,
  inviteCode,
  passwordProblem,
  refusedCode,
} from './invite';

const useStyles = makeStyles()((theme) => ({
  options: {
    position: 'fixed',
    top: theme.spacing(2),
    right: theme.spacing(2),
  },
  container: {
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(2),
    overflowWrap: 'anywhere',
  },
  title: {
    display: 'flex',
    alignItems: 'center',
    gap: theme.spacing(0.5),
  },
}));

/**
 * `/invite#<code>`: a new account, or a new password for an existing one. The code stays in the address until it is
 * accepted, because the phone app loads the page again after a while in the background. Afterwards the page goes
 * straight to the game: the login page would ask the phone app for the token of whoever was signed in before.
 * On a phone outside the app, the way into the app comes first.
 */
const InvitePage = () => {
  const { classes } = useStyles();
  const theme = useTheme();
  const attributes = useSelector((state) => state.session.server.attributes);
  const wide = useMediaQuery(theme.breakpoints.up('lg'));
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const t = useTranslation();
  const gameT = useGameTranslation();
  const signOut = useSignOut();
  const code = inviteCode(useLocation().hash);

  const [invitation, setInvitation] = useState(null);
  const [problem, setProblem] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [previous, setPrevious] = useState(null);
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [inBrowser, setInBrowser] = useState(false);
  const [, setLoginName] = usePersistedState('loginEmail', '');

  useEffect(() => {
    let current = true;
    setInvitation(null);
    setProblem(null);
    const check = async () => {
      const [answer, user] = await Promise.all([
        code ? askInvitation('check', { code }) : { problem: refusedCode },
        readSession().catch(() => null),
      ]);
      if (!current) return;
      setPrevious(user);
      setInvitation(answer.value ?? null);
      setProblem(answer.problem ?? null);
    };
    check();
    return () => {
      current = false;
    };
  }, [code, attempt]);

  const accept = async () => {
    const early = passwordProblem(password);
    setProblem(early);
    if (early) return;
    setBusy(true);
    try {
      await signOut();
    } catch {
      setProblem({ key: 'gameServerUnreachable', field: 'form' });
      setBusy(false);
      return;
    }
    setPrevious(null);
    dispatch(sessionActions.updateUser(null));
    const answer = await askInvitation(
      'accept',
      acceptance(invitation.kind, { code, name, password }),
    );
    if (answer.problem) {
      setProblem(answer.problem);
      setBusy(false);
      return;
    }
    const user = answer.value;
    window.sessionStorage.removeItem('postLogin');
    setLoginName(user.email);
    dispatch(sessionActions.updateUser(user));
    await generateLoginToken();
    navigate('/', { replace: true });
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    accept();
  };

  if (!invitation && !problem) {
    return <Loader />;
  }

  const newPassword = invitation?.kind === 'password';
  const app = inBrowser
    ? null
    : appOffer(code, { native: nativeEnvironment, navigator: window.navigator, attributes });
  const refused = problem && !problem.field;
  const fieldError = (field) => (problem?.field === field ? gameT(problem.key) : null);
  const stay = previous && (
    <Button onClick={() => navigate('/', { replace: true })}>
      {gameT('gameInviteStay', { name: previous.name })}
    </Button>
  );

  let content;
  if (refused) {
    content = (
      <>
        <Typography variant="h5" component="h1">
          {gameT(problem.key)}
        </Typography>
        <Typography>{gameT('gameInviteAsk')}</Typography>
        {stay || (
          <Button onClick={() => navigate('/login', { replace: true })}>{t('loginLogin')}</Button>
        )}
      </>
    );
  } else if (!invitation) {
    content = (
      <>
        <Alert severity="error">{gameT(problem.key)}</Alert>
        <Button variant="contained" color="secondary" onClick={() => setAttempt(attempt + 1)}>
          {gameT('gameInviteRetry')}
        </Button>
      </>
    );
  } else if (app) {
    content = (
      <>
        <Typography variant="h5" component="h1">
          {gameT(newPassword ? 'gameInvitePasswordTitle' : 'gameInviteTitle')}
        </Typography>
        <Button variant="contained" color="secondary" href={app.open}>
          {gameT('gameInviteOpenApp')}
        </Button>
        {app.install && (
          <>
            <Button variant="outlined" color="secondary" href={app.install}>
              {gameT('gameInviteInstallApp')}
            </Button>
            <Typography variant="body2" color="textSecondary">
              {gameT('gameInviteInstallHint')}
            </Typography>
          </>
        )}
        <Button size="small" onClick={() => setInBrowser(true)}>
          {gameT('gameInviteInBrowser')}
        </Button>
      </>
    );
  } else {
    content = (
      <>
        <div className={classes.title}>
          <Typography variant="h5" component="h1">
            {gameT(newPassword ? 'gameInvitePasswordTitle' : 'gameInviteTitle')}
          </Typography>
          <InfoPopover
            label={gameT(newPassword ? 'gameInvitePasswordInfoShow' : 'gameInviteInfoShow')}
            text={gameT(newPassword ? 'gameInvitePasswordInfo' : 'gameInviteInfo')}
          />
        </div>
        {previous && previous.name !== invitation.name && (
          <>
            <Alert severity="info">{gameT('gameInviteSignedIn', { name: previous.name })}</Alert>
            {stay}
          </>
        )}
        <TextField
          required={!newPassword}
          label={t('sharedName')}
          name="username"
          value={newPassword ? invitation.name : name}
          autoComplete="username"
          autoFocus={!newPassword}
          error={Boolean(fieldError('name'))}
          helperText={fieldError('name')}
          onChange={(event) => setName(event.target.value)}
          slotProps={{ input: { readOnly: newPassword } }}
        />
        <PasswordField
          required
          label={t('userPassword')}
          name="password"
          value={password}
          autoComplete="new-password"
          autoFocus={newPassword}
          error={Boolean(fieldError('password'))}
          helperText={fieldError('password') ?? gameT('gameInvitePasswordHint')}
          onChange={(event) => setPassword(event.target.value)}
        />
        {fieldError('form') && <Alert severity="error">{fieldError('form')}</Alert>}
        <Button
          type="submit"
          variant="contained"
          color="secondary"
          onClick={handleSubmit}
          disabled={busy || !password || (!newPassword && !name.trim())}
        >
          {gameT(newPassword ? 'gameInvitePasswordSave' : 'gameInviteCreate')}
        </Button>
        {!newPassword && !previous && (
          <Button size="small" onClick={() => navigate('/login', { replace: true })}>
            {gameT('gameInviteHaveAccount')}
          </Button>
        )}
      </>
    );
  }

  return (
    <LoginLayout>
      <div className={classes.options}>
        <LanguageSelect />
      </div>
      <div className={classes.container}>
        {!wide && <LogoImage />}
        {content}
      </div>
    </LoginLayout>
  );
};

export default InvitePage;

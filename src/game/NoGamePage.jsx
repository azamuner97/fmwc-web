import { useSelector } from 'react-redux';
import { Alert, Paper, Typography, useMediaQuery, useTheme } from '@mui/material';
import { makeStyles } from 'tss-react/mui';
import BottomMenu from '../common/components/BottomMenu';
import Loader from '../common/components/Loader';
import { formatTime } from '../common/util/formatter';
import useGameTranslation from './useGameTranslation';

const useStyles = makeStyles()((theme) => ({
  root: {
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
  },
  content: {
    flexGrow: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    overflowWrap: 'anywhere',
    gap: theme.spacing(1),
    padding: theme.spacing(3),
  },
  account: {
    marginTop: theme.spacing(3),
  },
  menu: {
    width: theme.dimensions.drawerWidthDesktop,
    margin: theme.spacing(1.5),
  },
}));

/** Instead of the map and the Game page while the account has no open game, or until the server has said so. */
const NoGamePage = ({ screen }) => {
  const { classes } = useStyles();
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const t = useGameTranslation();
  const user = useSelector((state) => state.session.user);
  const { noGame, statusError } = useSelector((state) => state.game);

  return (
    <div className={classes.root}>
      <div className={classes.content}>
        {screen === 'loading' ? (
          (statusError && <Alert severity="warning">{t('gameServerUnreachable')}</Alert>) || (
            <Loader />
          )
        ) : (
          <>
            <Typography variant="h5" component="h1">
              {screen === 'closed'
                ? t('gameClosedTitle', { session: noGame.sessionName })
                : t('gameNoGameTitle')}
            </Typography>
            {screen === 'closed' && noGame.closedAt && (
              <Typography variant="body2" color="textSecondary">
                {formatTime(noGame.closedAt, 'minutes')}
              </Typography>
            )}
            <Typography>{t(screen === 'closed' ? 'gameClosedText' : 'gameNoGameText')}</Typography>
            <Typography className={classes.account} variant="body2" color="textSecondary">
              {t('gameSignedInAs', { name: user.name })}
            </Typography>
          </>
        )}
      </div>
      {desktop && (
        <Paper square elevation={3} className={classes.menu}>
          <BottomMenu />
        </Paper>
      )}
    </div>
  );
};

export default NoGamePage;

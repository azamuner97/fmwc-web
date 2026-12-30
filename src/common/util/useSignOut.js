import { useDispatch } from 'react-redux';
import { errorsActions } from '../../store';
import useGameTranslation from '../../game/useGameTranslation';
import {
  nativePostMessage,
  requestLoginToken,
  storedNotificationToken,
} from '../components/NativeInterface';
import { createSignOut } from './signOut';

const signOut = createSignOut({
  request: (...parameters) => fetch(...parameters),
  getPushToken: storedNotificationToken,
  clearPushToken: () => window.localStorage.removeItem('notificationToken'),
  getLoginToken: requestLoginToken,
  postMessage: nativePostMessage,
});

/** Signs out on this device (signOut.js) and says when the phone may still get messages for the old account. */
const useSignOut = () => {
  const dispatch = useDispatch();
  const t = useGameTranslation();
  return async () => {
    if (!(await signOut())) dispatch(errorsActions.push(t('gameSignOutPushKept')));
  };
};

export default useSignOut;

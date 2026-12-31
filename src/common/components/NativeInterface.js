import { useEffect, useState } from 'react';
import dayjs from 'dayjs';
import { useDispatch, useSelector } from 'react-redux';
import { useAsyncTask } from '../../reactHelper';
import { sessionActions } from '../../store';
import fetchOrThrow from '../util/fetchOrThrow';
import { addNotificationToken } from '../util/notificationTokens';
import { selectPhoneConfig } from '../../game/phoneConfig';
import { useLocalization } from './LocalizationProvider';

export const nativeEnvironment =
  window.appInterface || (window.webkit && window.webkit.messageHandlers.appInterface);

export const nativePostMessage = (message) => {
  if (window.webkit && window.webkit.messageHandlers.appInterface) {
    window.webkit.messageHandlers.appInterface.postMessage(message);
  } else if (window.appInterface) {
    window.appInterface.postMessage(message);
  }
};

const createLoginToken = async () => {
  try {
    const expiration = dayjs().add(6, 'months').toISOString();
    const response = await fetch('/api/session/token', {
      method: 'POST',
      body: new URLSearchParams(`expiration=${expiration}`),
    });
    return response.ok ? await response.text() : '';
  } catch {
    return '';
  }
};

/** Hands the phone app its own sign-in. Without one it cannot send, so a failure is not accepted at once. */
export const generateLoginToken = async () => {
  if (nativeEnvironment) {
    let token = await createLoginToken();
    for (let retries = 2; !token && retries > 0; retries -= 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      token = await createLoginToken();
    }
    nativePostMessage(`login|${token}`);
  }
};

/** The push token this phone registered for the signed-in account, or null (a browser has none). */
export const storedNotificationToken = () => {
  try {
    return window.localStorage.getItem('notificationToken');
  } catch {
    return null;
  }
};

export const handleLoginTokenListeners = new Set();
window.handleLoginToken = (token) => {
  handleLoginTokenListeners.forEach((listener) => listener(token));
};

/** The login token the phone app holds, or null: a browser has none, and an app without one does not answer. */
export const requestLoginToken = () =>
  new Promise((resolve) => {
    if (!nativeEnvironment) {
      resolve(null);
      return;
    }
    const finish = (token) => {
      handleLoginTokenListeners.delete(finish);
      resolve(token);
    };
    handleLoginTokenListeners.add(finish);
    setTimeout(finish, 2000, null);
    nativePostMessage('authentication');
  });

const updateNotificationTokenListeners = new Set();
window.updateNotificationToken = (token) => {
  updateNotificationTokenListeners.forEach((listener) => listener(token));
};

export const handleNativeNotificationListeners = new Set();
window.handleNativeNotification = (message) => {
  handleNativeNotificationListeners.forEach((listener) => listener(message));
};

const NativeInterface = () => {
  const dispatch = useDispatch();

  const user = useSelector((state) => state.session.user);
  const [notificationToken, setNotificationToken] = useState(null);
  // The phone as this account registered it; a new object after each registration, also of the same token.
  const [registration, setRegistration] = useState(() => ({ token: storedNotificationToken() }));
  const { language } = useLocalization();

  useEffect(() => {
    const listener = (token) => setNotificationToken(token);
    updateNotificationTokenListeners.add(listener);
    return () => updateNotificationTokenListeners.delete(listener);
  }, [setNotificationToken]);

  useAsyncTask(
    async ({ signal }) => {
      if (user && notificationToken) {
        try {
          window.localStorage.setItem('notificationToken', notificationToken);
        } catch {
          // Storage restrictions must not prevent server-side token registration.
        }
        // Do not overwrite tokens or other attributes using an old Redux snapshot.
        const currentResponse = await fetchOrThrow('/api/session', { signal });
        const currentUser = await currentResponse.json();
        if (signal.aborted || currentUser.id !== user.id) return;
        const tokens = addNotificationToken(
          currentUser.attributes?.notificationTokens,
          notificationToken,
        );
        if (tokens !== currentUser.attributes?.notificationTokens) {
          const updatedUser = {
            ...currentUser,
            attributes: {
              ...currentUser.attributes,
              notificationTokens: tokens,
            },
          };

          const response = await fetchOrThrow(`/api/users/${user.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(updatedUser),
            signal,
          });
          const registeredUser = await response.json();
          if (signal.aborted) return;
          dispatch(sessionActions.updateUser(registeredUser));
        }
        setNotificationToken(null);
        setRegistration({ token: notificationToken });
      }
    },
    [user, notificationToken, setNotificationToken, dispatch],
  );

  // The server sends this phone its game pushes in the language the app shows. Best effort: without a report it
  // keeps the last one, and the next start of the app reports again.
  const userId = user?.id;
  useEffect(() => {
    if (!nativeEnvironment || !userId || !registration.token) return undefined;
    const controller = new AbortController();
    fetch('/api/game-notifications/language', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language, token: registration.token }),
      signal: controller.signal,
    }).catch(() => {});
    return () => controller.abort();
  }, [userId, registration, language]);

  // Once for every change this page learns of, the phone app reads its configuration again.
  const phoneConfig = useSelector(selectPhoneConfig);
  useEffect(() => {
    if (phoneConfig) nativePostMessage('game');
  }, [phoneConfig]);

  return null;
};

export default NativeInterface;

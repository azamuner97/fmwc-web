import { removeNotificationToken } from './notificationTokens.js';
import { readSession } from './session.js';

/**
 * Signs out whoever is signed in on this device: their account forgets this phone's push token, the session ends and
 * the phone app forgets its login token. The app can still hold that token when the web view has lost the session;
 * then it is used once more, because only the account itself can remove the push token.
 *
 * Returns whether the push token is gone. Throws, still signed in, when the server cannot be reached.
 */
export const createSignOut =
  ({ request, getPushToken, clearPushToken, getLoginToken, postMessage }) =>
  async () => {
    const pushToken = getPushToken();
    let removed = true;
    if (pushToken) {
      try {
        let user = await readSession({ request });
        const loginToken = user ? null : await getLoginToken();
        if (loginToken) {
          const response = await request(`/api/session?token=${encodeURIComponent(loginToken)}`);
          if (response.ok) user = await response.json();
        }
        removed = Boolean(user);
        const tokens = user?.attributes?.notificationTokens;
        const remaining = removeNotificationToken(tokens, pushToken);
        if (tokens && remaining !== tokens) {
          const response = await request(`/api/users/${user.id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...user,
              attributes: { ...user.attributes, notificationTokens: remaining || undefined },
            }),
          });
          if (!response.ok) throw new Error(`Push token failed (${response.status})`);
        }
        clearPushToken();
      } catch {
        removed = false;
      }
    }
    await request('/api/session', { method: 'DELETE' });
    postMessage('logout');
    return removed;
  };

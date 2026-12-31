// The decisions of the invitation page: reading the code, whether the phone app can take it, what goes to the server
// and what its refusals mean.

/** The server's rule, needed for a helpful message before anything is sent. */
export const PASSWORD_LENGTH = 8;

/** The code of `/invite#<code>`; empty without one. */
export const inviteCode = (hash) => hash.replace(/^#/, '').trim();

const phoneSystem = ({ userAgent, maxTouchPoints }) => {
  if (/Android/.test(userAgent)) return 'android';
  if (/iPhone|iPad/.test(userAgent)) return 'ios';
  // An iPad calls itself a Mac, but no Mac has a touch screen.
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1 ? 'ios' : null;
};

/**
 * How a phone outside its app gets there: `{ open, install }`, the address that opens the app with this code and the
 * one to install it from (null if the server has none). Null where the form comes at once: on a computer, in the app
 * itself (`native`), and for anything that does not look like a code.
 */
export const appOffer = (code, { native, navigator, attributes }) => {
  const system = native ? null : phoneSystem(navigator);
  if (!system || !/^[A-Z2-7]{32}$/.test(code)) return null;
  return {
    open: `ch.fangmiwetchasch.app://invite#${code}`,
    install: (system === 'ios' ? attributes.appUrlIos : attributes.appUrlAndroid) || null,
  };
};

// `field` is where the text belongs; without one the code itself is refused and no form helps.
const refusals = new Map([
  ['invalid', { key: 'gameInviteInvalid' }],
  ['expired', { key: 'gameInviteExpired' }],
  ['used', { key: 'gameInviteUsed' }],
  ['nameTaken', { key: 'gameInviteNameTaken', field: 'name' }],
  ['nameInvalid', { key: 'gameInviteNameInvalid', field: 'name' }],
  ['passwordInvalid', { key: 'gameInvitePasswordInvalid', field: 'password' }],
]);

const failed = { key: 'gameInviteFailed', field: 'form' };
const unreachable = { key: 'gameServerUnreachable', field: 'form' };

export const refusedCode = refusals.get('invalid');

export const passwordProblem = (password) =>
  password.length < PASSWORD_LENGTH ? refusals.get('passwordInvalid') : null;

/** Asks one of the public calls: `{ value }`, or `{ problem }` with its text key and field. */
export const askInvitation = async (action, body, request = fetch) => {
  try {
    const response = await request(`/api/game-invitations/${action}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.ok) return { value: await response.json() };
    if (response.status >= 500) return { problem: unreachable };
    const { code } = await response.json().catch(() => ({}));
    return { problem: refusals.get(code) ?? failed };
  } catch {
    return { problem: unreachable };
  }
};

/** What accepting sends: a password code belongs to an account that has its name already. */
export const acceptance = (kind, { code, name, password }) =>
  kind === 'password' ? { code, password } : { code, name: name.trim(), password };

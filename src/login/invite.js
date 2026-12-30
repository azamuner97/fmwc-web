// The decisions of the invitation page: reading the code, what goes to the server and what its refusals mean.

/** The server's rule, needed for a helpful message before anything is sent. */
export const PASSWORD_LENGTH = 8;

/** The code of `/invite#<code>`; empty without one. */
export const inviteCode = (hash) => hash.replace(/^#/, '').trim();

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

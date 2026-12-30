/**
 * Who is signed in, as the server says: the user, or null for nobody (also an ended or blocked sign-in). Throws when
 * the server does not say, because that is no reason to sign in again.
 */
export const readSession = async ({ request = fetch, signal } = {}) => {
  const response = await request('/api/session', { signal, cache: 'no-store' });
  if (response.ok) return response.json();
  if (response.status === 401 || response.status === 404) return null;
  throw new Error(`Session failed (${response.status})`);
};

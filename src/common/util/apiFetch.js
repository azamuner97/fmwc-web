import createSyncSignal from './syncSignal.js';

const unauthorized = createSyncSignal();
export const listenUnauthorized = unauthorized.listen;

/** `fetch` for the pages of a signed-in person. A 401 is announced, so that App can check whether they still are. */
export default async (input, init) => {
  const response = await fetch(input, init);
  if (response.status === 401) unauthorized.request();
  return response;
};

// Loads and keeps the signed-in player's or supporter's own sent pings while the Game page or the live map shows
// them. The server announces a new one with SENT_INVALIDATION, during a live ping every few seconds.

import apiFetch from '../common/util/apiFetch.js';
import createSyncSignal from '../common/util/syncSignal.js';
import { gameMemberKey, holdsJokers } from './gameView.js';
import {
  appendSentPage,
  hasOlderRunning,
  readSentPage,
  refreshSentPages,
  sentPageUrl,
} from './sentPings.js';

export const SENT_REFRESH_MS = 5000;
const RETRY_MS = 30000;
// How many further pages one refresh reads to learn the end of an older live ping.
const REFRESH_PAGES = 5;

const empty = Object.freeze({
  memberKey: null,
  data: null,
  failed: false,
  busyMore: false,
  failedMore: false,
  focus: null,
});

export const createSentPings = ({
  request = (...parameters) => apiFetch(...parameters),
  now = () => Date.now(),
  setTimer = (...parameters) => setTimeout(...parameters),
  clearTimer = (timer) => clearTimeout(timer),
} = {}) => {
  const changed = createSyncSignal();
  let state = empty;
  let member = null;
  let controller = null;
  let users = 0;
  let timer = null;
  let lastLoad = -Infinity;
  let loading = false;
  let refreshWanted = false;
  let moreWanted = false;

  const update = (values) => {
    state = { ...state, ...values };
    changed.request();
  };

  const stopTimer = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };

  const readPage = async (signal, before) => {
    const response = await request(sentPageUrl(before), { signal, cache: 'no-store' });
    // The server no longer takes the account for this player or supporter.
    if (response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error(`Sent pings failed (${response.status})`);
    const page = readSentPage(await response.json(), member);
    if (!page) throw new Error('Invalid sent pings');
    return page;
  };

  const refreshed = async (signal) => {
    const known = state.data;
    let page = await readPage(signal);
    for (let count = 0; page && count < REFRESH_PAGES && hasOlderRunning(known, page); count += 1) {
      const next = await readPage(signal, page.cursor);
      page = next && appendSentPage(page, next);
    }
    return page && refreshSentPages(known, page);
  };

  // One request at a time; whatever was asked for meanwhile follows.
  // A failed refresh is shown and repeated; a failed further page is shown at the button, which is there again.
  const run = async (work, refreshing) => {
    const current = controller;
    loading = true;
    try {
      const data = await work(current.signal);
      if (current === controller) {
        update({ data, failed: !data, busyMore: moreWanted });
      }
    } catch {
      if (current === controller) {
        update({ [refreshing ? 'failed' : 'failedMore']: true, busyMore: moreWanted });
        if (refreshing) retry();
      }
    } finally {
      if (current === controller) {
        loading = false;
        next();
      }
    }
  };

  function next() {
    if (!member || loading) return;
    if (moreWanted) {
      moreWanted = false;
      if (state.data?.cursor) {
        run(async (signal) => {
          const page = await readPage(signal, state.data.cursor);
          return page && appendSentPage(state.data, page);
        }, false);
        return;
      }
      update({ busyMore: false });
    }
    if (!refreshWanted || !users) return;
    const wait = lastLoad + SENT_REFRESH_MS - now();
    stopTimer();
    if (wait > 0) {
      timer = setTimer(() => {
        timer = null;
        next();
      }, wait);
      return;
    }
    refreshWanted = false;
    lastLoad = now();
    run(refreshed, true);
  }

  /** Reads again, at most every SENT_REFRESH_MS: a request in between is made up for once afterwards. */
  const refresh = () => {
    refreshWanted = true;
    next();
  };

  function retry() {
    if (timer !== null || !users) return;
    timer = setTimer(() => {
      timer = null;
      refresh();
    }, RETRY_MS);
  }

  return {
    getState: () => state,
    subscribe: changed.listen,
    refresh,
    /** The member whose pings are kept; another one, a hunter or null forgets everything. */
    open: (value) => {
      const participant = holdsJokers(value?.role) ? value : null;
      controller?.abort();
      stopTimer();
      controller = participant && new AbortController();
      member = participant;
      loading = false;
      moreWanted = false;
      lastLoad = -Infinity;
      state = { ...empty, memberKey: gameMemberKey(participant) };
      changed.request();
      if (participant) refresh();
    },
    /** Loads while something shows the pings; returns the function that ends it. */
    attach: () => {
      users += 1;
      refresh();
      let used = true;
      return () => {
        if (!used) return;
        used = false;
        users -= 1;
        if (!users) stopTimer();
      };
    },
    loadMore: () => {
      if (!state.data?.cursor || moreWanted || state.busyMore) return;
      moreWanted = true;
      update({ busyMore: true, failedMore: false });
      next();
    },
    /** One ping of the history to show on the live map ({ kind, ...place }), or null. */
    focus: (ping) => {
      if (state.focus !== ping) update({ focus: ping });
    },
  };
};

export const sentPings = createSentPings();

import { useEffect, useRef } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { gameActions, sessionActions } from '../store';
import apiFetch from '../common/util/apiFetch';
import fetchOrThrow from '../common/util/fetchOrThrow';
import createRefreshScheduler from '../common/util/refreshScheduler';
import {
  GAME_INVALIDATIONS,
  gameAccountKey,
  gameMemberKey,
  holdsJokers,
  readsJokers,
  listenGameSync,
  selectGameMembership,
  serverClock,
  validGameJokers,
  validGameStatus,
} from './gameView';
import { readsTransport, validGameTransport } from './transportView';
import { readNoGame } from './gameScreen';
import { QUEUE_RETRY_MS, transportQueue } from './transportQueue';
import { sentPings } from './sentPingsStore';
import { gameNotificationHistoryKey } from '../main/gameNotificationHistory';
import useGameMembership from './useGameMembership';

const REQUEST_LIMIT = 30;
// Without a live connection nothing announces changes, so the member endpoints are read more often, as after an error.
const DISCONNECTED_REFRESH_MS = 5000;
const CONNECTED_REFRESH_MS = 30000;

// Rides and visits; null for a member the server refuses them to, or on a server without them.
const loadTransport = async (member, options) => {
  if (!readsTransport(member.role)) return null;
  const response = await apiFetch('/api/game-transport', options);
  if (response.status === 403 || response.status === 404) return null;
  if (!response.ok) {
    throw new Error((await response.text()) || `Game transport failed (${response.status})`);
  }
  const transport = await response.json();
  if (!validGameTransport(transport)) throw new Error('Invalid game response');
  return transport;
};

// The generation of the member's notifications changes when the game is reset; null while it is not read yet.
const notificationGeneration = (state) => {
  const { key, generation } = state.gameNotifications;
  const own = gameNotificationHistoryKey(
    window.location.origin,
    selectGameMembership(state),
    generation,
  );
  return own !== null && own === key ? generation : null;
};

/**
 * Keeps the game store current for every signed-in account except administrators. Membership comes only from
 * /api/game-status (a 403 with a reason means none); the member's requests, jokers, timetable and rides are read once the status
 * names a member, and again on the server's game invalidations and reconnects (through requestGameSync), when the app
 * returns to the foreground, and periodically as a fallback. Accounts without membership keep asking at the same
 * interval, so a membership bound later shows up. It also opens the queue of a player's or supporter's saved taps and
 * sends it whenever there may be a connection again, on every page of the app. The player's or supporter's own sent
 * pings are kept for that member only (sentPingsStore.js).
 */
const GameController = () => {
  const dispatch = useDispatch();
  const store = useStore();
  const user = useSelector((state) => state.session.user);
  const socket = useSelector((state) => state.session.socket);
  const socketRef = useRef(socket);
  socketRef.current = socket;
  const key = gameAccountKey(user);
  const memberKey = gameMemberKey(useGameMembership());

  useEffect(() => {
    if (!key) return undefined;
    const controller = new AbortController();
    let lastLoad = 0;
    // Whether the server has announced a change of the status since its last answer.
    let announced = false;
    let clock = null;
    const options = { signal: controller.signal };
    const membership = () => selectGameMembership(store.getState());
    const detailsScheduler = createRefreshScheduler({
      load: async () => {
        const member = membership();
        if (!member) return null;
        const [requestsResponse, jokersResponse, timetableResponse, transport] = await Promise.all([
          fetchOrThrow(`/api/game-requests?limit=${REQUEST_LIMIT}`, options),
          readsJokers(member.role)
            ? fetchOrThrow('/api/game-jokers', options)
            : Promise.resolve(null),
          fetchOrThrow('/api/game-timetable', options),
          loadTransport(member, options),
        ]);
        const requests = await requestsResponse.json();
        const jokers = jokersResponse ? await jokersResponse.json() : null;
        const timetable = await timetableResponse.json();
        if (
          !Array.isArray(requests) ||
          (jokers && !validGameJokers(jokers)) ||
          !Array.isArray(timetable)
        ) {
          throw new Error('Invalid game response');
        }
        return { memberKey: gameMemberKey(member), requests, jokers, timetable, transport };
      },
      apply: (payload) => {
        if (payload) dispatch(gameActions.refresh({ key, ...payload }));
      },
      fail: (error) => {
        if (error.name !== 'AbortError')
          dispatch(
            gameActions.failed({
              key,
              memberKey: gameMemberKey(membership()),
              message: error.message,
            }),
          );
      },
    });
    const statusScheduler = createRefreshScheduler({
      load: async () => {
        const sentAt = Date.now();
        lastLoad = sentAt;
        const response = await apiFetch('/api/game-status', { ...options, cache: 'no-store' });
        if (!response.ok) {
          const body = await response.text();
          const noGame = response.status === 403 ? readNoGame(body) : null;
          if (noGame) return { noGame };
          throw new Error(body || `Game status failed (${response.status})`);
        }
        const receivedAt = Date.now();
        const status = await response.json();
        if (!validGameStatus(status)) throw new Error('Invalid game status');
        clock = serverClock(status.serverTime, sentAt, receivedAt, clock);
        return {
          status,
          offsetMs: clock.offsetMs,
          refreshedAt: receivedAt,
        };
      },
      apply: ({ noGame, ...payload }) => {
        const before = gameMemberKey(membership());
        if (noGame) {
          dispatch(gameActions.noMembership({ key, noGame }));
          dispatch(sessionActions.resetLiveFilter());
        } else {
          dispatch(gameActions.refreshStatus({ key, ...payload, announced }));
        }
        announced = false;
        const after = gameMemberKey(membership());
        // A new member (or the first status) needs its own details at once.
        if (after && after !== before) detailsScheduler.schedule();
        // The server answered, so there is a connection.
        transportQueue.flush();
      },
      fail: (error) => {
        if (error.name !== 'AbortError')
          dispatch(gameActions.statusFailed({ key, message: error.message }));
      },
    });
    const schedule = () => {
      statusScheduler.schedule();
      if (membership()) detailsScheduler.schedule();
    };
    const unsubscribe = listenGameSync((resources) => {
      if (resources?.includes('game-status')) announced = true;
      if (!resources || resources.some((resource) => GAME_INVALIDATIONS.includes(resource))) {
        schedule();
      }
    });
    schedule();
    const interval = setInterval(() => {
      const settled = socketRef.current && !store.getState().game.statusError;
      const period = settled ? CONNECTED_REFRESH_MS : DISCONNECTED_REFRESH_MS;
      if (Date.now() - lastLoad < period) return;
      schedule();
      // Otherwise a new ping is announced; the store asks only while something shows the pings.
      if (!socketRef.current && !document.hidden) sentPings.refresh();
    }, DISCONNECTED_REFRESH_MS);
    const onVisibility = () => {
      if (!document.hidden) schedule();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onVisibility);
    window.addEventListener('online', schedule);
    return () => {
      controller.abort();
      statusScheduler.cancel();
      detailsScheduler.cancel();
      unsubscribe();
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onVisibility);
      window.removeEventListener('online', schedule);
    };
  }, [dispatch, store, key]);

  useEffect(() => {
    const member = selectGameMembership(store.getState());
    if (!key || !memberKey || !holdsJokers(member?.role)) return undefined;
    sentPings.open(member);
    transportQueue.open(member, {
      onChange: (queue) => dispatch(gameActions.queueChanged({ key, memberKey, queue })),
      onTransport: (transport) =>
        dispatch(gameActions.refreshTransport({ key, memberKey, transport })),
      generation: () => notificationGeneration(store.getState()),
    });
    const onStorage = (event) => transportQueue.storageChanged(event.key);
    const interval = setInterval(transportQueue.flush, QUEUE_RETRY_MS);
    window.addEventListener('online', transportQueue.flush);
    window.addEventListener('storage', onStorage);
    return () => {
      sentPings.open(null);
      transportQueue.open(null);
      clearInterval(interval);
      window.removeEventListener('online', transportQueue.flush);
      window.removeEventListener('storage', onStorage);
    };
  }, [dispatch, store, key, memberKey]);

  return null;
};

export default GameController;

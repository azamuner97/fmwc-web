import { useEffect, useSyncExternalStore } from 'react';
import { useSelector } from 'react-redux';
import { gameMemberKey, listenGameSync, SENT_INVALIDATION } from './gameView';
import { sentPings } from './sentPingsStore';
import useGameMembership from './useGameMembership';

const nothing = {
  memberKey: null,
  data: null,
  failed: false,
  busyMore: false,
  failedMore: false,
  focus: null,
};

/**
 * The signed-in player's or supporter's own sent pings, kept current while the component is shown. Everybody else
 * gets nothing, and nothing is asked for.
 */
const useSentPings = () => {
  const memberKey = gameMemberKey(useGameMembership());
  const state = useSyncExternalStore(sentPings.subscribe, sentPings.getState);

  useEffect(() => {
    const release = sentPings.attach();
    const refresh = () => {
      if (!document.hidden) sentPings.refresh();
    };
    // No resources means that the connection was lost and is back.
    const unsubscribe = listenGameSync((resources) => {
      if (!resources || resources.includes(SENT_INVALIDATION)) refresh();
    });
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('online', refresh);
    return () => {
      release();
      unsubscribe();
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('online', refresh);
    };
  }, []);

  // A reset of the game empties the log without a word about it, but starts a new generation of notifications.
  const generation = useSelector((state) => state.gameNotifications.generation);
  useEffect(() => sentPings.refresh(), [generation]);

  return memberKey && state.memberKey === memberKey ? state : nothing;
};

export default useSentPings;

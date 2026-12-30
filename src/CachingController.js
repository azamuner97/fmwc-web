import { useDispatch, useSelector } from 'react-redux';
import {
  geofencesActions,
  groupsActions,
  driversActions,
  maintenancesActions,
  calendarsActions,
} from './store';
import { useAsyncTask } from './reactHelper';
import fetchOrThrow from './common/util/fetchOrThrow';
import { loadGeofences } from './common/util/geofences';
import { gameMemberKey } from './game/gameView';
import useGameMembership from './game/useGameMembership';

const CachingController = () => {
  const authenticated = useSelector((state) => !!state.session.user);
  const administrator = useSelector((state) => Boolean(state.session.user?.administrator));
  // A game that opens or closes, and another role, change which groups and geofences the account may see.
  const memberKey = gameMemberKey(useGameMembership());
  const dispatch = useDispatch();

  useAsyncTask(
    async ({ signal }) => {
      if (authenticated) {
        const geofences = await loadGeofences({ administrator }, { signal });
        if (geofences) {
          dispatch(geofencesActions.refresh(geofences));
        }
      }
    },
    // eslint-disable-next-line @eslint-react/exhaustive-deps
    [authenticated, administrator, memberKey, dispatch],
  );

  useAsyncTask(
    async ({ signal }) => {
      if (authenticated) {
        const response = await fetchOrThrow('/api/groups', { signal });
        dispatch(groupsActions.refresh(await response.json()));
      }
    },
    // eslint-disable-next-line @eslint-react/exhaustive-deps
    [authenticated, memberKey, dispatch],
  );

  useAsyncTask(
    async ({ signal }) => {
      if (authenticated) {
        const response = await fetchOrThrow('/api/drivers', { signal });
        dispatch(driversActions.refresh(await response.json()));
      }
    },
    [authenticated, dispatch],
  );

  useAsyncTask(
    async ({ signal }) => {
      if (authenticated) {
        const response = await fetchOrThrow('/api/maintenance', { signal });
        dispatch(maintenancesActions.refresh(await response.json()));
      }
    },
    [authenticated, dispatch],
  );

  useAsyncTask(
    async ({ signal }) => {
      if (authenticated) {
        const response = await fetchOrThrow('/api/calendars', { signal });
        dispatch(calendarsActions.refresh(await response.json()));
      }
    },
    [authenticated, dispatch],
  );

  return null;
};

export default CachingController;

import { useDispatch, useSelector } from 'react-redux';
import { geofencesActions } from '../../store';
import { useCatchCallback } from '../../reactHelper';
import { loadGeofences } from './geofences';

/** Loads the list of geofences into the store again. */
const useRefreshGeofences = () => {
  const dispatch = useDispatch();
  const administrator = useSelector((state) => Boolean(state.session.user?.administrator));

  return useCatchCallback(async () => {
    const geofences = await loadGeofences({ administrator });
    if (geofences) {
      dispatch(geofencesActions.refresh(geofences));
    }
  }, [administrator, dispatch]);
};

export default useRefreshGeofences;

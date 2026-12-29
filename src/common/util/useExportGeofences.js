import { useCatch } from '../../reactHelper';
import fetchOrThrow from './fetchOrThrow';
import { geofenceExportUrl } from './geofences';

/** Downloads the geofences with these IDs as one KML file. */
const useExportGeofences = () =>
  useCatch(async (ids) => {
    const url = geofenceExportUrl(ids);
    // Asked first, because a refused download would replace the app with the error.
    await fetchOrThrow(url);
    window.location.assign(url);
  });

export default useExportGeofences;

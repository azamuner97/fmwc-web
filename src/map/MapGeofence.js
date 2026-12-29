import { useSelector } from 'react-redux';
import { useTheme } from '@mui/material/styles';
import { map } from './core/MapView';
import useMapLayer from './core/useMapLayer';
import { findFonts, geofenceToFeature } from './core/mapUtil';
import { useTranslation } from '../common/components/LocalizationProvider';
import useGameMembership from '../game/useGameMembership';
import useGameTranslation from '../game/useGameTranslation';
import useNow from '../game/useNow';
import { fieldFeature } from './geofenceField';

const linePaint = {
  'line-color': ['get', 'color'],
  'line-width': ['get', 'width'],
  'line-opacity': ['get', 'opacity'],
};

const MapGeofence = () => {
  const theme = useTheme();
  const t = useTranslation();

  const geofences = useSelector((state) => state.geofences.items);
  const gameT = useGameTranslation();
  const role = useGameMembership()?.role ?? null;
  // A start is labelled with its date from midnight on, so the day is read again now and then.
  const now = useNow(60000);
  const today = new Date(now).toDateString();

  useMapLayer({
    layers: [
      {
        key: 'fill',
        type: 'fill',
        filter: ['all', ['==', '$type', 'Polygon']],
        metadata: { 'traccar:title': t('sharedGeofences') },
        paint: {
          'fill-color': ['get', 'color'],
          'fill-outline-color': ['get', 'color'],
          'fill-opacity': ['coalesce', ['get', 'fillOpacity'], 0.1],
        },
      },
      {
        key: 'line',
        type: 'line',
        filter: ['!has', 'dashed'],
        metadata: { 'traccar:title': t('sharedGeofences') },
        paint: linePaint,
      },
      {
        key: 'dashed',
        type: 'line',
        filter: ['has', 'dashed'],
        metadata: { 'traccar:title': t('sharedGeofences') },
        paint: { ...linePaint, 'line-dasharray': [3, 2] },
      },
      {
        key: 'title',
        type: 'symbol',
        metadata: { 'traccar:title': t('sharedGeofences') },
        layout: {
          'text-field': '{name}',
          'text-font': findFonts(map),
          'text-size': 12,
        },
        paint: {
          'text-halo-color': 'white',
          'text-halo-width': 1,
        },
      },
    ],
    layersDeps: [t],
    data: {
      type: 'FeatureCollection',
      features: Object.values(geofences)
        .filter((geofence) => !geofence.attributes.hide)
        .map((geofence) =>
          fieldFeature(geofenceToFeature(theme, geofence), geofence.attributes, {
            t: gameT,
            role,
            now,
          }),
        ),
    },
    dataDeps: [geofences, theme, gameT, role, today],
  });

  return null;
};

export default MapGeofence;

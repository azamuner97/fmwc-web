import { useCallback, useRef } from 'react';
import { map } from './core/MapView';
import useMapLayer from './core/useMapLayer';
import { findFonts, toMapCoordinates } from './core/mapUtil';

const onMouseEnter = () => (map.getCanvas().style.cursor = 'pointer');
const onMouseLeave = () => (map.getCanvas().style.cursor = '');

/**
 * The member's own tracker on the live map: a small dot with its card below, so that it stays readable beside or
 * beneath the blue GPS dot instead of hiding it. Never clustered.
 */
const MapServerMarker = ({ markers, onClick, disabled }) => {
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  const onMarkerClick = useCallback(
    (event) => {
      if (disabledRef.current) return;
      event.preventDefault();
      onClick?.(event.features[0].properties);
    },
    [onClick],
  );

  const on = { mouseenter: onMouseEnter, mouseleave: onMouseLeave, click: onMarkerClick };

  useMapLayer({
    topmost: true,
    layers: [
      {
        type: 'circle',
        paint: {
          'circle-radius': 6,
          'circle-color': ['get', 'color'],
          'circle-stroke-color': 'white',
          'circle-stroke-width': 2,
        },
        on,
      },
      {
        key: 'title',
        type: 'symbol',
        layout: {
          'text-field': ['get', 'title'],
          'text-font': findFonts(map),
          'text-size': 12,
          'text-anchor': 'top',
          // Below the GPS dot when both are at the same place.
          'text-offset': [0, 1.2],
          'text-allow-overlap': true,
        },
        paint: {
          'text-color': ['get', 'color'],
          'text-halo-color': 'white',
          'text-halo-width': 1.5,
        },
        on,
      },
    ],
    layersDeps: [onMarkerClick],
    data: {
      type: 'FeatureCollection',
      features: markers.map(({ latitude, longitude, ...properties }) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: toMapCoordinates(longitude, latitude) },
        properties,
      })),
    },
    dataDeps: [markers],
  });

  return null;
};

export default MapServerMarker;

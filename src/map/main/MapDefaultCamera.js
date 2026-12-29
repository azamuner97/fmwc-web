import * as maplibregl from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { usePreference } from '../../common/util/preferences';
import { map } from '../core/MapView';
import { toMapCoordinates } from '../core/mapUtil';

/** A ref that says whether the member has moved the map, or centred it on the GPS dot, since the page opened. */
export const useMapMoved = () => {
  const movedRef = useRef(false);
  useEffect(() => {
    const onMoveStart = (event) => {
      if (event.originalEvent || event.locationControl) movedRef.current = true;
    };
    map.on('movestart', onMoveStart);
    return () => map.off('movestart', onMoveStart);
  }, []);
  return movedRef;
};

/** Moves the map to its usual place once, unless the member was faster (`movedRef` of useMapMoved). */
const MapDefaultCamera = ({ filteredPositions, movedRef }) => {
  const selectedDeviceId = useSelector((state) => state.devices.selectedId);

  const defaultLatitude = usePreference('latitude');
  const defaultLongitude = usePreference('longitude');
  const defaultZoom = usePreference('zoom', 0);

  const [initialized, setInitialized] = useState(false);

  useEffect(() => {
    if (initialized || movedRef.current) return;
    const selectedPosition = filteredPositions.find(
      (position) => position.deviceId === selectedDeviceId,
    );
    if (selectedPosition) {
      map.jumpTo({
        center: toMapCoordinates(selectedPosition.longitude, selectedPosition.latitude),
        zoom: Math.max(defaultZoom > 0 ? defaultZoom : map.getZoom(), 10),
      });
      setInitialized(true);
    } else {
      if (defaultLatitude && defaultLongitude) {
        map.jumpTo({
          center: toMapCoordinates(defaultLongitude, defaultLatitude),
          zoom: defaultZoom,
        });
        setInitialized(true);
      } else {
        const coordinates = filteredPositions.map((item) =>
          toMapCoordinates(item.longitude, item.latitude),
        );
        if (coordinates.length > 1) {
          const bounds = coordinates.reduce(
            (bounds, item) => bounds.extend(item),
            new maplibregl.LngLatBounds(coordinates[0], coordinates[1]),
          );
          const canvas = map.getCanvas();
          map.fitBounds(bounds, {
            duration: 0,
            padding: Math.min(canvas.width, canvas.height) * 0.1,
          });
          setInitialized(true);
        } else if (coordinates.length) {
          const [individual] = coordinates;
          map.jumpTo({
            center: individual,
            zoom: Math.max(defaultZoom > 0 ? defaultZoom : map.getZoom(), 10),
          });
          setInitialized(true);
        }
      }
    }
  }, [
    selectedDeviceId,
    initialized,
    defaultLatitude,
    defaultLongitude,
    defaultZoom,
    filteredPositions,
    movedRef,
  ]);

  return null;
};

export default MapDefaultCamera;

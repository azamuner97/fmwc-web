import { useCallback, useEffect } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import { useTheme } from '@mui/material/styles';
import { map } from './core/MapView';
import MapMarkers from './MapMarkers';
import { formatTime, getStatusColor } from '../common/util/formatter';
import { mapIconKey } from './core/preloadImages';
import { useAttributePreference } from '../common/util/preferences';
import { fromMapCoordinates } from './core/mapUtil';
import { resolveRoleMarker } from './roleMarkerUtils';
import MapServerMarker from './MapServerMarker';
import { cardText, deviceCard } from './deviceCards';
import { markerCards } from './markerCards';
import { useCardViewer } from '../common/util/useDeviceCards';
import useGameTranslation from '../game/useGameTranslation';
import { ownOldLocation } from '../game/gameNow';
import { formatDayClock } from '../game/gameView';

const MapPositionMarkers = ({
  positions,
  onMapClick,
  onMarkerClick,
  showStatus,
  selectedPosition,
  titleField,
  disabled,
  disableClustering,
}) => {
  const devices = useSelector((state) => state.devices.items);
  const selectedDeviceId = useSelector((state) => state.devices.selectedId);

  const theme = useTheme();
  const t = useGameTranslation();
  const viewer = useCardViewer();
  const oldLocation = useSelector((state) => ownOldLocation(state.game.status), shallowEqual);

  const mapClusterPreference = useAttributePreference('mapCluster', true);
  const mapCluster = disableClustering ? false : mapClusterPreference;
  const directionType = useAttributePreference('mapDirection', 'selected');

  const onMapClickCallback = useCallback(
    (event) => {
      if (!event.defaultPrevented && onMapClick) {
        const [longitude, latitude] = fromMapCoordinates(event.lngLat.lng, event.lngLat.lat);
        onMapClick(latitude, longitude);
      }
    },
    [onMapClick],
  );

  useEffect(() => {
    map.on('click', onMapClickCallback);
    return () => map.off('click', onMapClickCallback);
  }, [onMapClickCallback]);

  // On the live map (`showStatus`) the own tracker is a small marker beside the GPS dot.
  const isServerMarker = (position) =>
    showStatus && deviceCard(devices[position.deviceId], viewer)?.card === 'server';

  const buildServerMarker = (position) => {
    const title = `${t(markerCards.server.text)} ${formatDayClock(position.fixTime)}`;
    return {
      id: position.id,
      deviceId: position.deviceId,
      latitude: position.latitude,
      longitude: position.longitude,
      title: oldLocation ? `${title}\n${t('gameNowGpsStale')}` : title,
      color: oldLocation ? theme.palette.warning.main : markerCards.server.color,
    };
  };

  const buildMarker = (position) => {
    const device = devices[position.deviceId];
    const card = deviceCard(device, viewer);
    let showDirection;
    switch (directionType) {
      case 'none':
        showDirection = false;
        break;
      case 'all':
        showDirection = position.course > 0;
        break;
      default:
        showDirection = selectedPosition?.id === position.id && position.course > 0;
        break;
    }
    const color = showStatus
      ? position.attributes.color || getStatusColor(device.status)
      : 'neutral';
    const roleMarker = resolveRoleMarker(device);
    const titles = { name: device.name, fixTime: formatTime(position.fixTime, 'seconds') };
    return {
      id: position.id,
      deviceId: position.deviceId,
      latitude: position.latitude,
      longitude: position.longitude,
      image: roleMarker?.image || `${mapIconKey(device.category)}-${color}`,
      title: titles[titleField || 'name'],
      ...(card && { card: cardText(t, card), cardColor: markerCards[card.card].color }),
      rotation: position.course,
      direction: showDirection,
      ...(roleMarker && {
        roleNumber: roleMarker.number,
        roleNumberSize: roleMarker.textSize,
        statusColor: color,
      }),
    };
  };

  const shown = positions.filter((it) => devices.hasOwnProperty(it.deviceId));
  const markers = shown.filter((it) => !isServerMarker(it)).map(buildMarker);
  const serverMarkers = shown.filter(isServerMarker).map(buildServerMarker);

  const onClick = useCallback(
    (properties) => onMarkerClick?.(properties.id, properties.deviceId),
    [onMarkerClick],
  );

  return (
    <>
      <MapMarkers
        markers={markers.filter((it) => it.deviceId !== selectedDeviceId)}
        showTitles
        direction
        cluster={mapCluster}
        onClick={onClick}
        disabled={disabled}
      />
      <MapMarkers
        markers={markers.filter((it) => it.deviceId === selectedDeviceId)}
        showTitles
        direction
        onClick={onClick}
        disabled={disabled}
      />
      <MapServerMarker markers={serverMarkers} onClick={onClick} disabled={disabled} />
    </>
  );
};

export default MapPositionMarkers;

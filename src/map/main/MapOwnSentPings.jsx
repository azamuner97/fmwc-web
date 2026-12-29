import { useCallback, useEffect, useMemo, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '@mui/material';
import { devicesActions } from '../../store';
import { map } from '../core/MapView';
import { toMapCoordinates } from '../core/mapUtil';
import MapSentPings from '../MapSentPings';
import SentPingsPanel from '../SentPingsPanel';
import { sentMarkers, withPing } from '../../game/sentPings';
import { sentPings } from '../../game/sentPingsStore';
import useSentPings from '../../game/useSentPings';

/**
 * Whether the live map was opened to show a ping of the history. It then starts there instead of at its usual place;
 * leaving the map forgets the ping.
 */
export const useSentPingFocus = () => {
  const [focus] = useState(() => sentPings.getState().focus);
  useEffect(() => {
    if (focus) {
      map.jumpTo({
        center: toMapCoordinates(focus.longitude, focus.latitude),
        zoom: Math.max(map.getZoom(), 15),
      });
    }
    return () => sentPings.focus(null);
  }, [focus]);
  return Boolean(focus);
};

/** The last own ping per receiving group on the live map, and the ping chosen in the history. */
const MapOwnSentPings = ({ disabled }) => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const theme = useTheme();
  const { data, focus } = useSentPings();
  const selectedDeviceId = useSelector((state) => state.devices.selectedId);
  // The receiving groups of the tapped marker: a newer ping to them takes the place of the shown one.
  const [selected, setSelected] = useState([]);

  const pings = useMemo(() => withPing(data?.latest ?? [], focus), [data, focus]);
  const markers = useMemo(() => sentMarkers(pings), [pings]);

  const onClick = useCallback(
    (tapped) => {
      dispatch(devicesActions.selectId(null));
      if (focus && tapped.includes(focus)) {
        setSelected([]);
        return;
      }
      sentPings.focus(null);
      setSelected(tapped.flatMap((ping) => ping.audiences));
    },
    [dispatch, focus],
  );

  const close = () => {
    sentPings.focus(null);
    setSelected([]);
  };

  // One card at a time: the status card of a device takes its place.
  useEffect(() => {
    if (selectedDeviceId) {
      sentPings.focus(null);
      setSelected([]);
    }
  }, [selectedDeviceId]);

  const shown =
    focus && !selected.length
      ? [focus]
      : pings.filter((ping) => ping.audiences.some((audience) => selected.includes(audience)));
  return (
    <>
      <MapSentPings markers={markers} onClick={onClick} disabled={disabled} />
      {shown.length > 0 && (
        <SentPingsPanel
          pings={shown}
          onClose={close}
          onBack={focus && !selected.length ? () => navigate(-1) : undefined}
          desktopPadding={theme.dimensions.drawerWidthDesktop}
        />
      )}
    </>
  );
};

export default MapOwnSentPings;

import { useCallback } from 'react';
import { shallowEqual, useSelector } from 'react-redux';
import useGameTranslation from '../../game/useGameTranslation';
import { cardViewer, deviceCard, deviceLabel } from '../../map/deviceCards';

export const useCardViewer = () =>
  useSelector((state) => cardViewer(state.session.user, state.game), shallowEqual);

/** The card of a device for the signed-in account, as MarkerCard takes it; null without one. */
export const useDeviceCard = (device) => {
  const viewer = useCardViewer();
  return device ? deviceCard(device, viewer) : null;
};

/** A function that names a device with its card as plain text. */
export const useDeviceLabel = () => {
  const t = useGameTranslation();
  const viewer = useCardViewer();
  return useCallback((device) => deviceLabel(t, device, viewer), [t, viewer]);
};

// Decisions of the own-location dot (MapCurrentLocation), free of DOM and map.

export const locationPositionOptions = {
  enableHighAccuracy: true,
  maximumAge: 10000,
  timeout: 20000,
};

export const initialLocationState = {
  on: false,
  // 'none': the map stays where it is, 'pending': centre on the next fix, 'follow'
  centring: 'none',
  visible: true,
  denied: false,
  hasFix: false,
  stale: false,
  // A tap may have opened the permission prompt, which on some phones hides the page.
  asking: false,
};

export const isWatching = (state) => state.on && (state.visible || state.asking);

const stopped = (state) => ({
  ...state,
  on: false,
  centring: 'none',
  hasFix: false,
  stale: false,
  asking: false,
});

const tap = (state, { granted }) => {
  if (state.denied) return { state };
  if (!state.on) {
    return { state: { ...state, on: true, centring: 'pending', asking: !granted } };
  }
  if (state.centring !== 'none') {
    return { state: stopped(state) };
  }
  return state.hasFix
    ? { state: { ...state, centring: 'follow' }, camera: 'centre' }
    : { state: { ...state, centring: 'pending' } };
};

/*
 * Returns the next state and, where the map has to move, camera: 'centre' (bring the dot into the
 * middle and close enough) or 'follow' (keep it in the middle).
 */
export const reduceLocation = (state, event) => {
  switch (event.type) {
    case 'tap':
      return tap(state, event);
    case 'permission':
      if (event.permission === 'denied') {
        return { state: { ...stopped(state), denied: true } };
      }
      if (event.permission === 'granted' && event.autoStart && !state.on) {
        return { state: { ...state, on: true, denied: false } };
      }
      return { state: { ...state, denied: false } };
    case 'fix': {
      if (!state.on) return { state };
      const next = { ...state, hasFix: true, stale: false, asking: false };
      if (state.centring === 'pending') {
        return { state: { ...next, centring: 'follow' }, camera: 'centre' };
      }
      return state.centring === 'follow' ? { state: next, camera: 'follow' } : { state: next };
    }
    case 'error':
      if (!state.on) return { state };
      // Only a refused permission ends the watch.
      if (event.code === 1) {
        // A question that was only dismissed can be asked again, with another tap.
        return { state: { ...stopped(state), denied: event.permission !== 'prompt' } };
      }
      return { state: { ...state, stale: true, asking: false } };
    case 'moved':
      // While the first fix is outstanding only the person's own hand cancels the centring.
      if (state.centring === 'follow' || (state.centring === 'pending' && event.byHand)) {
        return { state: { ...state, centring: 'none' } };
      }
      return { state };
    case 'hidden':
      return {
        state: {
          ...state,
          visible: false,
          stale: state.hasFix,
          asking: state.asking && !event.leaving,
        },
      };
    case 'visible':
      // The permission may have been changed in the settings meanwhile.
      return { state: state.visible ? state : { ...state, visible: true, denied: false } };
    default:
      return { state };
  }
};

// The layers with a click listener of which a tap means only the topmost (`topmost` of useMapLayer). MapLibre itself
// calls the listener of every layer under the tap.
const layerIds = new Set();
const topmostByEvent = new WeakMap();

const topmostLayer = (map, event) => {
  if (!topmostByEvent.has(event)) {
    const layers = [...layerIds].filter((id) => map.getLayer(id));
    const [feature] = map.queryRenderedFeatures(event.point, { layers });
    topmostByEvent.set(event, feature?.layer.id);
  }
  return topmostByEvent.get(event);
};

/** Registers the layer and returns its click listener and the function that forgets the layer. */
export const topmostClick = (map, layerId, listener) => {
  layerIds.add(layerId);
  return {
    listener: (event) => {
      if (topmostLayer(map, event) === layerId) listener(event);
    },
    release: () => layerIds.delete(layerId),
  };
};

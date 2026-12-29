import { useId, useEffect } from 'react';
import { map } from './MapView';
import { createMapSource } from './mapLayerUtils';
import { topmostClick } from './topmostClick';

/** With `topmost`, a tap on several of the layers that have it calls only the click listener of the topmost one. */
const useMapLayer = ({
  enabled = true,
  source,
  layers,
  layersDeps,
  data,
  dataDeps = [],
  topmost = false,
}) => {
  const id = useId();

  useEffect(() => {
    if (!enabled) {
      return;
    }
    map.addSource(id, createMapSource(source, data));
    const releases = [];
    layers.forEach((layer) => {
      const { on, key, ...spec } = layer;
      const layerId = key ? `${id}-${key}` : id;
      map.addLayer({ ...spec, id: layerId, source: id });
      if (on) {
        const listeners = { ...on };
        if (topmost && on.click) {
          const click = topmostClick(map, layerId, on.click);
          listeners.click = click.listener;
          releases.push(click.release);
        }
        Object.entries(listeners).forEach(([type, listener]) => {
          map.on(type, layerId, listener);
          releases.push(() => map.off(type, layerId, listener));
        });
      }
    });
    return () => {
      releases.forEach((release) => release());
      layers.forEach(({ key }) => {
        const layerId = key ? `${id}-${key}` : id;
        if (map.getLayer(layerId)) {
          map.removeLayer(layerId);
        }
      });
      if (map.getSource(id)) {
        map.removeSource(id);
      }
    };
    // eslint-disable-next-line @eslint-react/exhaustive-deps
  }, [id, enabled, ...layersDeps]);

  useEffect(() => {
    if (enabled && data !== undefined) {
      map.getSource(id)?.setData(data);
    }
    // eslint-disable-next-line @eslint-react/exhaustive-deps
  }, [id, enabled, ...dataDeps]);

  return id;
};

export default useMapLayer;

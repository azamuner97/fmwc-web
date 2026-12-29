import { useCallback, useEffect, useRef } from 'react';
import { map } from './core/MapView';
import useMapLayer from './core/useMapLayer';
import { findFonts, toMapCoordinates } from './core/mapUtil';
import { markerCards } from './markerCards';
import { sentPingLabel } from '../game/sentPings';
import useGameTranslation from '../game/useGameTranslation';

const { color, text } = markerCards.sent;
const cardImage = 'sent-card';

const onMouseEnter = () => (map.getCanvas().style.cursor = 'pointer');
const onMouseLeave = () => (map.getCanvas().style.cursor = '');

// The violet card behind the text, stretched to fit it.
const addCardImage = () => {
  if (map.hasImage(cardImage)) return;
  const size = 24;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  context.fillStyle = color;
  if (context.roundRect) {
    context.roundRect(0, 0, size, size, 8);
    context.fill();
  } else {
    context.fillRect(0, 0, size, size);
  }
  map.addImage(cardImage, context.getImageData(0, 0, size, size), {
    pixelRatio: 2,
    stretchX: [[9, 15]],
    stretchY: [[9, 15]],
    content: [8, 4, 16, 20],
  });
};

/**
 * Markers of the own sent pings (`markers` of sentMarkers): a violet ring around the exact place, wide enough to stay
 * visible and tappable around the `Server` dot and the GPS dot, which are usually at the same place, and a card beside
 * it that names the groups and times. Rendered before the other markers, it lies below them, and a card gives way to
 * their icons and names. `onClick` gets the pings under a tap that hit no other marker.
 */
const MapSentPings = ({ markers, onClick, disabled }) => {
  const t = useGameTranslation();
  const currentRef = useRef(null);
  currentRef.current = { markers, onClick, disabled };

  const onTap = useCallback((event) => {
    if (currentRef.current.disabled) return;
    event.preventDefault();
    const tapped = new Set(event.features.map((feature) => feature.properties.index));
    const pings = currentRef.current.markers
      .filter((_, index) => tapped.has(index))
      .flatMap((marker) => marker.pings);
    if (pings.length) currentRef.current.onClick?.(pings);
  }, []);

  useEffect(() => addCardImage(), []);

  const on = { mouseenter: onMouseEnter, mouseleave: onMouseLeave, click: onTap };
  useMapLayer({
    topmost: true,
    // Never added again while the map is shown, because that would put it above the other markers.
    layersDeps: [],
    layers: [
      {
        // What takes the taps: invisible, and wider than the ring, whose free edge is too narrow for a finger.
        key: 'touch',
        type: 'circle',
        paint: { 'circle-radius': 18, 'circle-opacity': 0 },
        on,
      },
      {
        // A white edge around the ring, for dark maps.
        key: 'edge',
        type: 'circle',
        paint: {
          'circle-radius': 13,
          'circle-opacity': 0,
          'circle-stroke-color': '#ffffff',
          'circle-stroke-width': 1.5,
        },
      },
      {
        key: 'place',
        type: 'circle',
        paint: {
          'circle-radius': 10,
          'circle-color': color,
          'circle-opacity': 0.15,
          'circle-stroke-color': color,
          'circle-stroke-width': 3,
        },
      },
      {
        key: 'card',
        type: 'symbol',
        layout: {
          'icon-image': cardImage,
          'icon-text-fit': 'both',
          'text-field': ['get', 'label'],
          'text-font': findFonts(map),
          'text-size': 11,
          'text-max-width': 16,
          'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
          'text-radial-offset': 2,
          'text-justify': 'auto',
        },
        paint: { 'text-color': '#ffffff' },
        on,
      },
    ],
    data: {
      type: 'FeatureCollection',
      features: markers.map((marker, index) => ({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: toMapCoordinates(marker.longitude, marker.latitude),
        },
        properties: {
          index,
          label: [t(text), ...marker.pings.map((ping) => sentPingLabel(t, ping))].join('\n'),
        },
      })),
    },
    dataDeps: [markers, t],
  });

  return null;
};

export default MapSentPings;

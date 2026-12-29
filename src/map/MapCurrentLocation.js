import * as maplibregl from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { useTheme } from '@mui/material';
import { map } from './core/MapView';
import { toMapCoordinates } from './core/mapUtil';
import useGameTranslation from '../game/useGameTranslation';
import {
  initialLocationState,
  isWatching,
  locationPositionOptions,
  reduceLocation,
} from './currentLocationState';

// Remembered while the app is open, so that leaving the map and returning does not undo it.
let switchedOff = false;

const restartDelay = 30000;

const createElement = (tag, className, parent) => {
  const element = document.createElement(tag);
  element.className = className;
  parent?.appendChild(element);
  return element;
};

/*
 * An own control with the look of maplibre's GeolocateControl: that one always centres the map
 * when it starts and cannot be paused without losing its state.
 */
class LocationControl {
  constructor(autoStart) {
    this.autoStart = autoStart;
    this.state = initialLocationState;
    this.labels = {};
    this.supported = window.isSecureContext !== false && Boolean(navigator.geolocation);
  }

  onAdd() {
    this.container = createElement('div', 'maplibregl-ctrl maplibregl-ctrl-group');
    this.button = createElement('button', 'maplibregl-ctrl-geolocate', this.container);
    this.button.type = 'button';
    createElement('span', 'maplibregl-ctrl-icon', this.button).setAttribute('aria-hidden', 'true');
    this.button.addEventListener('click', this.onClick);
    this.container.addEventListener('contextmenu', (event) => event.preventDefault());

    const dot = createElement('div', 'maplibregl-user-location-dot');
    this.heading = createElement('span', '', dot);
    Object.assign(this.heading.style, {
      position: 'absolute',
      left: '2.5px',
      top: '-10px',
      borderLeft: '5px solid transparent',
      borderRight: '5px solid transparent',
      borderBottom: '8px solid #1da1f2',
      display: 'none',
    });
    const circle = createElement('div', 'maplibregl-user-location-accuracy-circle');
    // Taps go through to the markers and layers beneath.
    dot.style.pointerEvents = 'none';
    circle.style.pointerEvents = 'none';
    this.dot = new maplibregl.Marker({ element: dot, rotationAlignment: 'map' });
    this.circle = new maplibregl.Marker({ element: circle, pitchAlignment: 'map' });

    if (this.supported) {
      map.on('movestart', this.onMoveStart);
      map.on('dragstart', this.onDragStart);
      map.on('move', this.updateCircle);
      map.on('styledata', this.updateMarkers);
      document.addEventListener('visibilitychange', this.onVisibility);
      window.addEventListener('pagehide', this.onPageHide);
      window.addEventListener('pageshow', this.onVisibility);
      this.onVisibility();
      this.queryPermission();
    }

    this.render();
    return this.container;
  }

  onRemove() {
    this.removed = true;
    map.off('movestart', this.onMoveStart);
    map.off('dragstart', this.onDragStart);
    map.off('move', this.updateCircle);
    map.off('styledata', this.updateMarkers);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('pageshow', this.onVisibility);
    this.permissionStatus?.removeEventListener?.('change', this.onPermissionChange);
    this.clearWatch();
    this.dot.remove();
    this.circle.remove();
    this.container.remove();
  }

  setLabels(labels) {
    this.labels = labels;
    if (this.button) this.render();
  }

  // Without the Permissions API, or where it does not know geolocation, only a tap starts.
  async queryPermission() {
    try {
      const status = await navigator.permissions.query({ name: 'geolocation' });
      if (this.removed) return;
      this.permissionStatus = status;
      status.addEventListener?.('change', this.onPermissionChange);
      this.onPermissionChange();
    } catch {
      // starts with a tap
    }
  }

  onPermissionChange = () => {
    this.dispatch({
      type: 'permission',
      permission: this.permissionStatus.state,
      autoStart: this.autoStart && !switchedOff,
    });
  };

  onClick = () => {
    const wasOn = this.state.on;
    this.dispatch({ type: 'tap', granted: this.permissionStatus?.state === 'granted' });
    if (wasOn !== this.state.on) switchedOff = wasOn;
  };

  onMoveStart = (event) => {
    const resized = window.ResizeObserverEntry && event[0] instanceof window.ResizeObserverEntry;
    // Zooming by hand keeps the dot centred, as in the standard control.
    if (event.locationControl || resized || (event.originalEvent && map.isZooming())) return;
    this.dispatch({ type: 'moved', byHand: Boolean(event.originalEvent) });
  };

  onDragStart = () => this.dispatch({ type: 'moved', byHand: true });

  onVisibility = () => {
    this.dispatch({ type: document.visibilityState === 'hidden' ? 'hidden' : 'visible' });
  };

  onPageHide = () => this.dispatch({ type: 'hidden', leaving: true });

  onPosition = (position) => {
    this.position = position;
    this.clearRestart();
    this.dispatch({ type: 'fix' });
  };

  onError = (error) => {
    this.dispatch({
      type: 'error',
      code: error.code,
      permission: this.permissionStatus?.state,
    });
    // Some browsers drop the watch when the position is unavailable.
    if (error.code === 2 && this.watchId !== undefined && !this.restartId) {
      this.restartId = setTimeout(() => {
        this.clearWatch();
        this.updateWatch();
      }, restartDelay);
    }
  };

  dispatch(event) {
    if (this.removed) return;
    const { state, camera } = reduceLocation(this.state, event);
    this.state = state;
    if (!state.hasFix) this.position = undefined;
    this.updateWatch();
    this.render();
    this.updateMarkers();
    if (camera) this.moveCamera(camera);
  }

  updateWatch() {
    if (!isWatching(this.state)) {
      this.clearWatch();
    } else if (this.watchId === undefined) {
      this.watchId = navigator.geolocation.watchPosition(
        this.onPosition,
        this.onError,
        locationPositionOptions,
      );
    }
  }

  clearRestart() {
    clearTimeout(this.restartId);
    this.restartId = undefined;
  }

  clearWatch() {
    this.clearRestart();
    if (this.watchId !== undefined) {
      navigator.geolocation.clearWatch(this.watchId);
      this.watchId = undefined;
    }
  }

  coordinates() {
    const { longitude, latitude } = this.position.coords;
    return toMapCoordinates(longitude, latitude);
  }

  moveCamera(camera) {
    const center = this.coordinates();
    const options = { center };
    if (camera === 'centre') {
      const bounds = maplibregl.LngLatBounds.fromLngLat(
        new maplibregl.LngLat(...center),
        this.position.coords.accuracy,
      );
      const fitted = map.cameraForBounds(bounds, { maxZoom: 15 });
      options.zoom = Math.max(map.getZoom(), fitted?.zoom ?? 15);
    } else if (map.isZooming()) {
      return;
    }
    map.easeTo(options, { locationControl: true });
  }

  updateMarkers = () => {
    if (!this.position) {
      this.dot.remove();
      this.circle.remove();
      return;
    }
    const center = this.coordinates();
    this.circle.setLngLat(center).addTo(map);
    this.dot.setLngLat(center).addTo(map);
    const { heading, speed } = this.position.coords;
    // The heading of a standing device means nothing.
    const moving = Number.isFinite(heading) && speed !== 0;
    this.heading.style.display = moving && !this.state.stale ? 'block' : 'none';
    this.dot.setRotation(moving ? heading : 0);
    this.dot.getElement().classList.toggle('maplibregl-user-location-dot-stale', this.state.stale);
    this.updateCircle();
  };

  updateCircle = () => {
    if (!this.position) return;
    const center = this.dot.getLngLat();
    const point = map.project(center);
    const metersPerPixel = center.distanceTo(map.unproject([point.x + 100, point.y])) / 100;
    const diameter = `${((2 * this.position.coords.accuracy) / metersPerPixel).toFixed(2)}px`;
    const { style } = this.circle.getElement();
    style.width = diameter;
    style.height = diameter;
  };

  render() {
    const { on, centring, denied, hasFix, stale } = this.state;
    const { classList } = this.button;
    const mode = centring === 'none' ? 'background' : 'active';
    const set = (name, value) => classList.toggle(`maplibregl-ctrl-geolocate-${name}`, value);
    set('active', on && mode === 'active' && !stale);
    set('background', on && mode === 'background' && !stale);
    set('active-error', on && mode === 'active' && stale);
    set('background-error', on && mode === 'background' && stale);
    set('waiting', on && !hasFix && !stale);

    this.button.disabled = !this.supported || denied;
    let label = this.labels.find;
    if (window.isSecureContext === false) {
      label = this.labels.insecure;
    } else if (!this.supported || denied) {
      label = this.labels.unavailable;
    }
    this.button.title = label || '';
    this.button.setAttribute('aria-label', label || '');
    this.button.setAttribute('aria-pressed', String(on));
  }
}

const MapCurrentLocation = ({ autoStart = false }) => {
  const theme = useTheme();
  // The texts exist in English and German only; other languages fall back to English.
  const t = useGameTranslation();
  const controlRef = useRef(null);

  useEffect(() => {
    const control = new LocationControl(autoStart);
    controlRef.current = control;
    map.addControl(control, theme.direction === 'rtl' ? 'top-left' : 'top-right');
    return () => map.removeControl(control);
  }, [theme.direction, autoStart]);

  useEffect(() => {
    controlRef.current.setLabels({
      find: t('mapLocationFind'),
      unavailable: t('mapLocationUnavailable'),
      insecure: t('mapLocationInsecure'),
    });
  }, [t, theme.direction, autoStart]);

  return null;
};

export default MapCurrentLocation;

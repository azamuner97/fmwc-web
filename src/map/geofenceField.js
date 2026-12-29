// How the map draws a playing field. The server writes its state, start and groups on the geofence.

import { groupPlural, listText } from '../game/gameText.js';
import { formatClock } from '../game/gameView.js';

const ROLES = ['player', 'supporter', 'hunter'];
const SHOWN_FILL_OPACITY = 0.05;

/** `{ state, from, roles }` of a geofence that is a shown or active playing field, else null. */
export const playingField = (attributes) => {
  const state = attributes?.traccarToolFieldState;
  if (state !== 'shown' && state !== 'active') return null;
  const from = attributes.traccarToolFieldFrom;
  const roles = String(attributes.traccarToolFieldRoles ?? '').split(',');
  return {
    state,
    from: state === 'shown' && Number.isFinite(Date.parse(from)) ? from : null,
    roles: ROLES.filter((role) => roles.includes(role)),
  };
};

// The time of day, with the date when it is not today.
const startText = (value, now) => {
  const time = new Date(value);
  if (time.toDateString() === new Date(now).toDateString()) return formatClock(value);
  return time.toLocaleString(undefined, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/**
 * A geofence's map feature with what its playing field adds: the start and, unless it is the member's own, whose
 * field it is in the label; `dashed` and a weaker fill while it is only shown; a quieter line for a member of another
 * group. `role` is the signed-in member's, null for administrators; `t` comes from useGameTranslation. Any other
 * geofence stays as it is.
 */
export const fieldFeature = (feature, attributes, { t, role = null, now = Date.now() }) => {
  const field = playingField(attributes);
  if (!field) return feature;
  const own = field.roles.includes(role);
  const { name, opacity } = feature.properties;
  const groups = field.roles.map((item) => groupPlural(t, item));
  const label = [
    name,
    field.from && t('gameFieldFrom', { time: startText(field.from, now) }),
    !own && groups.length && t('gameFieldFor', { groups: listText(t, groups) }),
  ];
  return {
    ...feature,
    properties: {
      ...feature.properties,
      name: label.filter(Boolean).join(' · '),
      // Spectators have no field of their own, so none is quieter for them.
      opacity: !own && ROLES.includes(role) ? opacity / 2 : opacity,
      ...(field.state === 'shown' ? { dashed: true, fillOpacity: SHOWN_FILL_OPACITY } : {}),
    },
  };
};

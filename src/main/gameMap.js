import { normalizePositiveInteger, resolveRoleMarker } from '../map/roleMarkerUtils.js';
import { gameMembership, positiveId } from '../game/gameView.js';

// The live map's game filter (data model 2). Membership, catch state and the member's own tracker come only from the
// member's computed status (/api/game-status). The device markers traccarToolRole, traccarToolRoleNumber,
// traccarToolMirror and traccarToolGameSessionId are presentation the Tool's device setup writes from member and
// mirror rows; here they only map members to devices, by role and number, which identify a member within its session
// (numbers are never reused). A device must carry the matching session marker.

const mirrorDeviceAttribute = 'traccarToolMirror';
const gameSessionDeviceAttribute = 'traccarToolGameSessionId';
const participantRoles = new Set(['player', 'supporter']);

const memberKey = (role, number) => {
  const normalized = normalizePositiveInteger(number);
  return participantRoles.has(role) && normalized ? `${role}:${normalized}` : null;
};

/** The player or supporter a device belongs to (`role:number`), or null for hunters and unmarked devices. */
export const participantKey = (device) => {
  const marker = resolveRoleMarker(device);
  return marker ? memberKey(marker.role, marker.number) : null;
};

export const isMirrorDevice = (device) => device?.attributes?.[mirrorDeviceAttribute] === true;

/** Whether a device carries the matching session marker. */
export const inGameSession = (device, gameSessionId) => {
  const marked = normalizePositiveInteger(device?.attributes?.[gameSessionDeviceAttribute]);
  return marked !== null && marked === normalizePositiveInteger(gameSessionId);
};

const sessionParticipantKey = (device, gameSessionId) =>
  inGameSession(device, gameSessionId) ? participantKey(device) : null;

/**
 * Whether a device is a copy of the member's own location for somebody else. The server gives nobody the permission on
 * their own copies; this second barrier matters because a copy that was left over would show a person that they are a
 * speedhunt's target. Nothing in the app needs these copies.
 */
export const isOwnCopy = (device, membership) => {
  const number = normalizePositiveInteger(membership?.number);
  if (!number || !isMirrorDevice(device) || !inGameSession(device, membership.gameSessionId)) {
    return false;
  }
  const marker = resolveRoleMarker(device);
  return marker?.role === membership.role && marker.number === number;
};

/** The devices without the member's own copies; all of them without membership (administrators). */
export const withoutOwnCopies = (devices, membership) =>
  Object.fromEntries(
    Object.entries(devices || {}).filter(([, device]) => !isOwnCopy(device, membership)),
  );

/**
 * The roster of the member's own role: the catch roster (`participantOverview`) for players and supporters, the
 * participants for hunters and spectators.
 */
const roster = (status) => {
  const items = participantRoles.has(status?.role)
    ? status?.status?.participantOverview
    : status?.status?.participants;
  return Array.isArray(items) ? items : [];
};

/**
 * What the signed-in account must not see on the live map: caught players and supporters with their mirrors, and the
 * copies of the member's own location (`isOwnCopy`). Null means no filtering: administrators and accounts without
 * membership see the map unfiltered (fail-open), and so does a member until their status arrives.
 */
export const gameMapFilter = (user, game) => {
  const membership = gameMembership(user, game);
  if (!membership) return null;
  const caught = new Set();
  for (const item of roster(game.status)) {
    const key = item?.caught === true ? memberKey(item.role, item.number) : null;
    if (key) caught.add(key);
  }
  return { caught, membership };
};

export const filterLiveDevices = (devices, filter) =>
  Object.fromEntries(
    Object.values(devices || {})
      .filter((device) => {
        if (!filter) return true;
        if (isOwnCopy(device, filter.membership)) return false;
        const participant = sessionParticipantKey(device, filter.membership.gameSessionId);
        return !participant || !filter.caught.has(participant);
      })
      .map((device) => [device.id, device]),
  );

export const filterLivePositions = (positions, visibleDevices) =>
  Object.values(positions || {}).filter((position) => visibleDevices[position.deviceId]);

export const shouldClearSelectedDevice = (selectedDeviceId, visibleDevices) =>
  selectedDeviceId != null && !visibleDevices[selectedDeviceId];

/** The device of the member's own tracker, as their status names it (players, supporters and hunters), or null. */
export const ownTrackerId = (status) => positiveId(status?.trackerId);

import { resolveRoleMarker, normalizePositiveInteger } from './roleMarkerUtils.js';
import { markerCards } from './markerCards.js';
import { gameAccountKey, gameMembership, positiveId } from '../game/gameView.js';
import { inGameSession, isMirrorDevice } from '../main/gameMap.js';

// Which coloured card a device carries. The own pings are not devices: they come from /api/game-status/sent.

const gameSessionDeviceAttribute = 'traccarToolGameSessionId';
const audienceDeviceAttribute = 'traccarToolMirrorAudienceLabel';

/**
 * Who looks at the devices: { administrator, known, gameSessionId, trackerId }. `known` says whether the account's
 * own tracker can be told apart: not before the member's status has arrived.
 */
export const cardViewer = (user, game) => {
  const membership = gameMembership(user, game);
  if (membership) {
    return {
      administrator: false,
      known: true,
      gameSessionId: membership.gameSessionId,
      trackerId: positiveId(game.status.trackerId),
    };
  }
  const administrator = Boolean(user?.administrator);
  // An account the server refuses a status (403) takes part in no game, so it has no tracker of its own.
  const known = administrator || (game?.membership === 'none' && game.key === gameAccountKey(user));
  return { administrator, known, gameSessionId: null, trackerId: null };
};

/** The card of a device as { card, values } (a key of markerCards and what fills its text), or null. */
export const deviceCard = (device, viewer) => {
  const marked =
    resolveRoleMarker(device) &&
    normalizePositiveInteger(device.attributes[gameSessionDeviceAttribute]);
  if (!marked || (viewer.gameSessionId && !inGameSession(device, viewer.gameSessionId))) {
    return null;
  }
  if (device.id === viewer.trackerId) {
    return { card: 'server' };
  }
  if (isMirrorDevice(device)) {
    const audience = viewer.administrator && device.attributes[audienceDeviceAttribute];
    return audience ? { card: 'pingTo', values: { audience } } : { card: 'ping' };
  }
  return viewer.known ? { card: 'live' } : null;
};

/** A card's text, with `t` from useGameTranslation; empty without a card. */
export const cardText = (t, card) => (card ? t(markerCards[card.card].text, card.values) : '');

/** "Anarchist:in 2 · Ping an Tschugger": the device's name and card as plain text, for tables, files and pickers. */
export const deviceLabel = (t, device, viewer) =>
  [device?.name, cardText(t, device && deviceCard(device, viewer))].filter(Boolean).join(' · ');

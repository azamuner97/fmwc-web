import { gameMembership, gameMembershipKnown } from './gameView.js';

/**
 * What this page knows of the configuration the phone app reads (/api/game-app/config), as one value that changes with
 * it; null until it is settled who is signed in and what they play.
 */
export const selectPhoneConfig = ({ session: { user }, game }) =>
  user && gameMembershipKnown(user, game)
    ? JSON.stringify([
        user.id,
        gameMembership(user, game),
        game.status?.displayName,
        game.status?.groups,
        game.noGame,
        game.silentChanges,
      ])
    : null;

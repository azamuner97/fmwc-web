import { gameMembership, gameMembershipKnown } from './gameView.js';

/**
 * What the signed-in account sees: 'operator' for administrators, 'game' in an open session, 'closed' after it,
 * 'noGame' without one, and 'loading' until the server has said which.
 */
export const gameScreen = (user, game) => {
  if (!user) return 'loading';
  if (user.administrator) return 'operator';
  if (!gameMembershipKnown(user, game)) return 'loading';
  if (gameMembership(user, game)) return 'game';
  return game.noGame?.sessionName ? 'closed' : 'noGame';
};

/** The reason in a 403 of /api/game-status; null for a 403 that says something else, which is an error. */
export const readNoGame = (body) => {
  let value;
  try {
    value = JSON.parse(body);
  } catch {
    return null;
  }
  if (value?.code === 'noGame') return {};
  if (value?.code === 'closed') return { sessionName: value.sessionName, closedAt: value.closedAt };
  return null;
};

export const selectGameScreen = (state) => gameScreen(state.session.user, state.game);

/** Pages that need no game: only the settings. Everything else shows the game's data. */
export const needsGame = (pathname) => !/^\/settings(\/|$)/.test(pathname);

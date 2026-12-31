import assert from 'node:assert/strict';
import test from 'node:test';
import { gameActions, gameReducer } from '../store/game.js';
import { sessionActions } from '../store/session.js';
import { selectPhoneConfig } from './phoneConfig.js';

const status = (changes) => ({
  gameSessionId: 3,
  memberId: 40,
  role: 'player',
  number: 1,
  displayName: 'Anna',
  groups: { player: 'Rabbits' },
  hash: 'a',
  ...changes,
});

/** The messages the phone app gets: one whenever the value changes to another one that is known. */
const phone = () => {
  let user = null;
  let game = gameReducer(undefined, { type: 'start' });
  let last = null;
  const step = (action) => {
    game = gameReducer(game, action);
    const config = selectPhoneConfig({ session: { user }, game });
    const told = config !== null && config !== last;
    last = config;
    return told;
  };
  return {
    signIn: (value) => {
      user = value;
      return step(sessionActions.updateUser(value));
    },
    answer: (changes, announced = false) =>
      step(gameActions.refreshStatus({ key: String(user.id), status: status(changes), announced })),
    noGame: (noGame) => step(gameActions.noMembership({ key: String(user.id), noGame })),
    fail: () => step(gameActions.statusFailed({ key: String(user.id), message: 'offline' })),
  };
};

test('the phone app is told once after signing in, when the game of the account is known', () => {
  const { signIn, answer, noGame } = phone();
  assert.equal(signIn({ id: 5 }), false);
  assert.equal(answer(), true);
  assert.equal(signIn({ id: 5, name: 'Anna' }), false, 'the same account again');
  assert.equal(signIn(null), false);
  assert.equal(signIn({ id: 5 }), false);
  assert.equal(noGame({}), true);
  assert.equal(signIn({ id: 1, administrator: true }), true, 'an administrator plays in no game');
});

test('every change of session, phase, member, role, number, name or group is told once', () => {
  const { signIn, answer, noGame } = phone();
  signIn({ id: 5 });
  noGame({});
  const closed = { sessionName: 'Friday', closedAt: '2026-12-31T20:00:00Z' };
  for (const change of [
    () => answer(),
    () => answer({ memberId: 41, number: 2 }),
    () => answer({ memberId: 42, role: 'supporter' }),
    () => answer({ memberId: 42, role: 'supporter', groups: { player: 'Hares' }, hash: 'b' }),
    () => noGame({ ...closed }),
    () => answer({ gameSessionId: 4, memberId: 50 }),
    () => noGame({ ...closed, sessionName: 'Saturday' }),
    () => noGame({}),
  ]) {
    assert.equal(change(), true);
    assert.equal(change(), false, 'reading the same again tells nothing');
  }
});

test('the course of the game and failed reads tell nothing', () => {
  const { signIn, answer, fail } = phone();
  signIn({ id: 5 });
  answer();
  assert.equal(answer({ hash: 'b', running: true }, true), false);
  assert.equal(fail(), false);
  assert.equal(answer({ hash: 'b', running: true }), false);
});

test('an announced change that the status does not show is told: the key of the phone, for example', () => {
  const { signIn, answer } = phone();
  signIn({ id: 5 });
  answer();
  assert.equal(answer({}, true), true);
  assert.equal(answer(), false);
  assert.equal(answer({}, true), true);
});

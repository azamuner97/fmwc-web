import assert from 'node:assert/strict';
import test from 'node:test';
import { gameScreen, needsGame, readNoGame, showsMap } from './gameScreen.js';
import { gameActions, gameReducer } from '../store/game.js';
import { sessionActions } from '../store/session.js';

const user = { id: 5, name: 'Anna' };
const status = (changes = {}) => ({
  gameSessionId: 3,
  memberId: 40,
  role: 'player',
  number: 1,
  hash: '0123456789abcdef0123456789abcdef',
  status: {},
  ...changes,
});
const run = (...actions) => actions.reduce(gameReducer, undefined);
const signedIn = sessionActions.updateUser(user);
const member = (changes) =>
  gameActions.refreshStatus({ key: '5', status: status(changes), offsetMs: 0, refreshedAt: 1 });
const none = (noGame = {}) => gameActions.noMembership({ key: '5', noGame });

test('nothing is claimed before the server has answered this account', () => {
  assert.equal(gameScreen(null, run()), 'loading');
  assert.equal(gameScreen(user, run()), 'loading');
  assert.equal(gameScreen(user, run(signedIn)), 'loading');
  const failed = run(signedIn, gameActions.statusFailed({ key: '5', message: 'offline' }));
  assert.equal(gameScreen(user, failed), 'loading', 'no connection is not "no game"');
  assert.equal(gameScreen({ id: 6 }, run(signedIn, member())), 'loading');
});

test('administrators see the map at once', () => {
  const administrator = { id: 1, administrator: true };
  assert.equal(gameScreen(administrator, run()), 'operator');
});

test('a shared link shows its map without a game', () => {
  assert.equal(gameScreen({ id: 7, temporary: true }, run()), 'shared');
  assert.deepEqual(['operator', 'shared', 'game', 'closed', 'noGame', 'loading'].filter(showsMap), [
    'operator',
    'shared',
    'game',
  ]);
});

test('no game, an open one and a closed one', () => {
  assert.equal(gameScreen(user, run(signedIn, none())), 'noGame');
  assert.equal(gameScreen(user, run(signedIn, none(), member())), 'game');
  const closed = run(signedIn, member(), none({ sessionName: 'Hunt', closedAt: 'x' }));
  assert.equal(gameScreen(user, closed), 'closed');
  assert.equal(closed.noGame.sessionName, 'Hunt');
});

test('a hiccup and a new role never leave the game', () => {
  const hiccup = run(signedIn, member(), gameActions.statusFailed({ key: '5' }));
  assert.equal(gameScreen(user, hiccup), 'game');
  const changed = run(signedIn, member(), member({ memberId: 41, role: 'hunter' }));
  assert.equal(gameScreen(user, changed), 'game');
});

test('who signs in again starts without the old answer', () => {
  const again = run(signedIn, member(), sessionActions.updateUser(null), signedIn);
  assert.equal(gameScreen(user, again), 'loading');
  const same = run(signedIn, member(), sessionActions.updateUser({ ...user, name: 'Anna B' }));
  assert.equal(gameScreen(user, same), 'game', 'a changed account keeps its game');
});

test('only a 403 with a reason means that there is no game', () => {
  assert.deepEqual(readNoGame('{"code":"noGame","message":"x"}'), {});
  assert.deepEqual(readNoGame('{"code":"closed","sessionName":"Hunt","closedAt":"y"}'), {
    sessionName: 'Hunt',
    closedAt: 'y',
  });
  for (const body of ['', '<html>403</html>', 'null', '{"message":"Forbidden"}']) {
    assert.equal(readNoGame(body), null);
  }
});

test('only the settings work without a game', () => {
  assert.equal(needsGame('/'), true);
  assert.equal(needsGame('/game'), true);
  assert.equal(needsGame('/reports/combined'), true);
  assert.equal(needsGame('/settings/preferences'), false);
});

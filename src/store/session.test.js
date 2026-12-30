import assert from 'node:assert/strict';
import test from 'node:test';

import createRefreshScheduler from '../common/util/refreshScheduler.js';
import { sessionActions, sessionReducer } from './session.js';

const expectedDefaultFilter = {
  statuses: [],
  groups: [],
  geofences: [],
};

const withActiveFilter = (state) => {
  let updated = sessionReducer(
    state,
    sessionActions.updateLiveFilter({
      statuses: ['online'],
      groups: [684],
      geofences: [42],
    }),
  );
  updated = sessionReducer(updated, sessionActions.updateLiveFilterMap(true));
  return updated;
};

test('live filters start empty and map filtering starts disabled', () => {
  const state = sessionReducer(undefined, { type: 'test/init' });

  assert.deepEqual(state.liveFilter, expectedDefaultFilter);
  assert.equal(state.liveFilterMap, false);
});

test('same-user updates preserve live filters within the authenticated session', () => {
  let state = sessionReducer(undefined, sessionActions.updateUser({ id: 1, name: 'Player' }));
  state = withActiveFilter(state);
  state = sessionReducer(state, sessionActions.updateUser({ id: 1, name: 'Updated player' }));

  assert.deepEqual(state.liveFilter, {
    statuses: ['online'],
    groups: [684],
    geofences: [42],
  });
  assert.equal(state.liveFilterMap, true);
});

test('switching accounts resets live filters', () => {
  let state = sessionReducer(undefined, sessionActions.updateUser({ id: 1 }));
  state = withActiveFilter(state);
  state = sessionReducer(state, sessionActions.updateUser({ id: 2 }));

  assert.deepEqual(state.liveFilter, expectedDefaultFilter);
  assert.equal(state.liveFilterMap, false);
});

test('logout or authentication expiry resets live filters', () => {
  let state = sessionReducer(undefined, sessionActions.updateUser({ id: 1 }));
  state = withActiveFilter(state);
  state = sessionReducer(state, sessionActions.updateUser(null));

  assert.deepEqual(state.liveFilter, expectedDefaultFilter);
  assert.equal(state.liveFilterMap, false);
});

const NOW = Date.parse('2026-12-30T12:00:00Z');

const position = (deviceId, id, changes = {}) => ({
  id,
  deviceId,
  latitude: 47 + id / 1000,
  longitude: 8 + id / 1000,
  fixTime: '2026-12-30T11:59:00Z',
  ...changes,
});
const device = (id, positionId = 0) => ({ id, positionId });

/** The session of an account with trails, a server that answers when told to, and its reloads. */
const setup = (...positions) => {
  let state = sessionReducer(undefined, sessionActions.updateServer({ attributes: {} }));
  const dispatch = (action) => (state = sessionReducer(state, action));
  dispatch(sessionActions.updateUser({ id: 1, attributes: { mapLiveRoutes: 'all' } }));
  positions.forEach((item) => dispatch(sessionActions.updatePositions([item])));
  const requests = [];
  let run;
  // As GameProximityController does it.
  const scheduler = createRefreshScheduler({
    load: () => {
      dispatch(sessionActions.requestPositions());
      return new Promise((resolve, reject) => requests.push({ resolve, reject }));
    },
    apply: (answer) => {
      dispatch(sessionActions.refreshPositions({ ...answer, now: NOW }));
      dispatch(sessionActions.pruneDeviceAccess(answer.devices.map((item) => item.id)));
    },
    setTimer: (callback) => (run = callback),
    clearTimer: () => {},
  });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  return {
    state: () => state,
    ids: () => Object.values(state.positions).map((item) => item.id),
    trail: (deviceId) => state.history[deviceId]?.length,
    receive: (item) => dispatch(sessionActions.updatePositions([item])),
    remove: (deviceId) => dispatch(sessionActions.removeDeviceData(deviceId)),
    request: async () => {
      scheduler.schedule();
      run();
      await settle();
      const { resolve, reject } = requests.at(-1);
      return {
        answer: (devices, answered) => {
          resolve({ devices, positions: answered });
          return settle();
        },
        fail: () => {
          reject(new Error('failed'));
          return settle();
        },
      };
    },
  };
};

test('a reload drops the position and trail of a device that has none any more', async () => {
  const session = setup(position(11, 1), position(11, 2), position(12, 3), position(12, 4));
  const reload = await session.request();
  await reload.answer([device(11), device(12, 4)], [position(12, 4)]);

  assert.deepEqual(session.ids(), [4]);
  assert.equal(session.trail(11), undefined);
  assert.equal(session.trail(12), 2);
});

test('a reload without changes keeps every position and trail, and adds new ones', async () => {
  const session = setup(position(11, 1), position(11, 2), position(12, 3));
  const before = session.state();
  const first = await session.request();
  assert.equal(session.state().positions, before.positions);
  await first.answer([device(11, 2), device(12, 3)], [position(11, 2), position(12, 3)]);

  assert.deepEqual(session.state().positions, before.positions);
  assert.deepEqual(session.state().history, before.history);

  const second = await session.request();
  await second.answer(
    [device(11, 5), device(12, 3), device(13, 6)],
    [position(11, 5), position(12, 3), position(13, 6)],
  );
  assert.deepEqual(session.ids(), [5, 3, 6]);
  assert.equal(session.trail(11), 3);
});

test('positions that arrive during a reload stay, also over older ones in its answer', async () => {
  const session = setup(position(11, 1), position(12, 2));
  const reload = await session.request();
  session.receive(position(11, 3));
  session.receive(position(12, 4));
  session.receive(position(13, 5));
  await reload.answer([device(11), device(12, 2), device(13)], [position(12, 2)]);

  assert.deepEqual(session.ids(), [3, 4, 5]);
  assert.equal(session.trail(12), 2);

  const next = await session.request();
  await next.answer([device(11), device(12, 4), device(13)], [position(12, 4)]);
  assert.deepEqual(session.ids(), [4]);
});

test('a position removed during a reload comes back with its answer', async () => {
  const session = setup(position(11, 1));
  const reload = await session.request();
  session.remove(11);
  await reload.answer([device(11, 1)], [position(11, 1)]);

  assert.deepEqual(session.ids(), [1]);
});

test('of two reloads only the later one counts, whichever answers first', async () => {
  const session = setup(position(11, 1), position(12, 2));
  const older = await session.request();
  session.receive(position(12, 3));
  const newer = await session.request();
  await newer.answer([device(11), device(12)], []);
  assert.deepEqual(session.ids(), []);
  await older.answer([device(11, 1), device(12, 2)], [position(11, 1), position(12, 2)]);
  assert.deepEqual(session.ids(), []);

  session.receive(position(11, 4));
  const first = await session.request();
  const second = await session.request();
  await first.answer([device(11)], []);
  assert.deepEqual(session.ids(), [4]);
  await second.answer([device(11, 4)], [position(11, 4)]);
  assert.deepEqual(session.ids(), [4]);
});

test('a failed reload keeps everything', async () => {
  const session = setup(position(11, 1), position(11, 2));
  const before = session.state();
  const reload = await session.request();
  await reload.fail();

  assert.equal(session.state().positions, before.positions);
  assert.equal(session.state().history, before.history);
});

test('a device the account no longer sees goes, even if it sent during the reload', async () => {
  const session = setup(position(11, 1), position(12, 2));
  const reload = await session.request();
  session.receive(position(12, 3));
  await reload.answer([device(11, 1)], [position(11, 1)]);

  assert.deepEqual(session.ids(), [1]);
  assert.equal(session.trail(12), undefined);
});

test('a last location too old for the answer stays while the server has one', async () => {
  const old = { fixTime: '2007-05-15T11:59:00Z' };
  const session = setup(position(11, 1, old), position(12, 2));
  const reload = await session.request();
  // Device 12 names a location that was deleted.
  await reload.answer([device(11, 1), device(12, 2)], []);
  assert.deepEqual(session.ids(), [1]);

  const afterReset = await session.request();
  await afterReset.answer([device(11)], []);
  assert.deepEqual(session.ids(), []);
});

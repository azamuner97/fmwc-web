import assert from 'node:assert/strict';
import test from 'node:test';

import { combineReducers, configureStore } from '@reduxjs/toolkit';
import { devicesReducer } from './devices.js';
import { sessionActions, sessionReducer } from './session.js';
import throttleMiddleware from './throttleMiddleware.js';

const position = (deviceId, id) => ({ id, deviceId, fixTime: '2026-12-30T11:59:00Z' });
const refresh = (devices, positions) =>
  sessionActions.refreshPositions({ devices, positions, now: Date.parse('2026-12-30T12:00:00Z') });

test('a reload counts positions that wait in the throttle to when they arrived', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const store = configureStore({
    reducer: combineReducers({ devices: devicesReducer, session: sessionReducer }),
    middleware: () => [throttleMiddleware],
  });
  const ids = () => Object.values(store.getState().session.positions).map((item) => item.id);
  const receive = (item) => store.dispatch(sessionActions.updatePositions([item]));
  store.dispatch(sessionActions.updateServer({ attributes: {} }));
  store.dispatch(sessionActions.updateUser({ id: 1, attributes: {} }));
  for (let id = 1; id <= 5; id += 1) receive(position(11, id));
  receive(position(11, 6));
  receive(position(12, 7));
  assert.deepEqual(ids(), [5], 'the last ones wait');

  store.dispatch(sessionActions.requestPositions());
  receive(position(12, 8));
  store.dispatch(refresh([{ id: 11 }, { id: 12 }], []));
  assert.deepEqual(ids(), [8]);

  t.mock.timers.tick(1500);
  assert.deepEqual(ids(), [8], 'nothing comes back');
});

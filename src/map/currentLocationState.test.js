import assert from 'node:assert/strict';
import test from 'node:test';
import { initialLocationState, isWatching, reduceLocation } from './currentLocationState.js';

const run = (...events) =>
  events.reduce((result, event) => reduceLocation(result.state, event), {
    state: initialLocationState,
  });

const permission = (value, autoStart = true) => ({
  type: 'permission',
  permission: value,
  autoStart,
});
const tap = { type: 'tap', granted: false };
const fix = { type: 'fix' };
const hidden = { type: 'hidden' };
const visible = { type: 'visible' };
const moved = (byHand = true) => ({ type: 'moved', byHand });

test('starts by itself only when allowed already, and never moves the map', () => {
  for (const value of ['prompt', 'denied', undefined]) {
    assert.equal(isWatching(run(permission(value)).state), false);
  }
  assert.equal(isWatching(run(permission('granted', false)).state), false);
  const result = run(permission('granted'), fix);
  assert.equal(isWatching(result.state), true);
  assert.equal(result.camera, undefined);
  assert.equal(run(permission('granted'), fix, fix).camera, undefined);
});

test('a tap centres on the dot and follows it, another one switches it off', () => {
  assert.equal(run(tap, fix).camera, 'centre');
  assert.equal(run(tap, fix, fix).camera, 'follow');
  const off = run(tap, fix, tap).state;
  assert.equal(off.on, false);
  assert.equal(off.hasFix, false);
});

test('a tap on a dot which started by itself centres at once', () => {
  const result = run(permission('granted'), fix, tap);
  assert.equal(result.camera, 'centre');
  assert.equal(result.state.centring, 'follow');
  const early = run(permission('granted'), tap);
  assert.equal(early.camera, undefined);
  assert.equal(reduceLocation(early.state, fix).camera, 'centre');
});

test('moving the map ends the centring but not the dot', () => {
  const result = run(tap, fix, moved(), fix);
  assert.equal(result.camera, undefined);
  assert.equal(isWatching(result.state), true);
  assert.equal(reduceLocation(result.state, tap).camera, 'centre');
  assert.equal(run(tap, fix, moved(false), fix).camera, undefined);
  assert.equal(run(tap, moved(false), fix).camera, 'centre');
  assert.equal(run(tap, moved(), fix).camera, undefined);
});

test('pauses while hidden and resumes in the same state', () => {
  const paused = run(tap, fix, hidden).state;
  assert.equal(isWatching(paused), false);
  assert.equal(paused.stale, true);
  const resumed = run(tap, fix, hidden, visible);
  assert.equal(isWatching(resumed.state), true);
  assert.equal(resumed.state.stale, true);
  assert.equal(reduceLocation(resumed.state, fix).camera, 'follow');
  assert.equal(isWatching(run(tap, fix, tap, hidden, visible).state), false);
});

test('a permission prompt which hides the page keeps the first request', () => {
  assert.equal(isWatching(run(tap, hidden).state), true);
  assert.equal(isWatching(run(tap, hidden, fix).state), false);
  assert.equal(isWatching(run(tap, { type: 'hidden', leaving: true }).state), false);
  assert.equal(isWatching(run({ type: 'tap', granted: true }, hidden).state), false);
  assert.equal(isWatching(run(permission('granted'), hidden).state), false);
});

test('a timeout or lost signal greys the dot and keeps watching', () => {
  for (const code of [2, 3]) {
    const state = run(tap, fix, { type: 'error', code }).state;
    assert.equal(state.stale, true);
    assert.equal(isWatching(state), true);
    assert.equal(reduceLocation(state, fix).state.stale, false);
  }
});

test('a refusal ends the watch until the page is shown again or the permission changes', () => {
  const refused = run(tap, { type: 'error', code: 1 }).state;
  assert.equal(refused.denied, true);
  assert.equal(isWatching(refused), false);
  assert.equal(reduceLocation(refused, tap).state.on, false);
  assert.equal(run(tap, { type: 'error', code: 1 }, hidden, visible).state.denied, false);
  assert.equal(run(permission('denied'), permission('prompt')).state.denied, false);
});

test('a dismissed permission question can be asked again, but only by a tap', () => {
  const dismissed = run(permission('prompt'), tap, {
    type: 'error',
    code: 1,
    permission: 'prompt',
  }).state;
  assert.equal(dismissed.denied, false);
  assert.equal(isWatching(dismissed), false);
  assert.equal(isWatching(reduceLocation(dismissed, permission('prompt')).state), false);
  assert.equal(isWatching(reduceLocation(dismissed, tap).state), true);
  for (const value of ['denied', 'granted', undefined]) {
    const refused = run(tap, { type: 'error', code: 1, permission: value }).state;
    assert.equal(refused.denied, true);
  }
});

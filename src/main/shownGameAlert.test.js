import assert from 'node:assert/strict';
import test from 'node:test';
import { createShownGameAlertReport } from './shownGameAlert.js';

const setup = (options = {}) => {
  const frames = [];
  const sent = [];
  const state = { token: 'phone-1', visible: true };
  const report = createShownGameAlertReport({
    isPhoneApp: true,
    getToken: () => state.token,
    isVisible: () => state.visible,
    nextFrame: (callback) => frames.push(callback),
    send: async (body) => {
      sent.push(body);
    },
    ...options,
  });
  return { frames, sent, state, report, draw: () => frames.splice(0).forEach((frame) => frame()) };
};

test('the phone app reports a shown alert with its own push token, once it is drawn', () => {
  const { report, draw, sent } = setup();
  report('alert-1');
  assert.deepEqual(sent, []);
  draw();
  assert.deepEqual(sent, []);
  draw();
  assert.deepEqual(sent, [{ alertId: 'alert-1', token: 'phone-1' }]);
});

test('a browser and a phone without a push token report nothing', () => {
  const browser = setup({ isPhoneApp: false });
  browser.report('alert-1');
  assert.equal(browser.frames.length, 0);
  const unregistered = setup({ getToken: () => null });
  unregistered.report('alert-1');
  assert.equal(unregistered.frames.length, 0);
});

test('an app that went to the background before drawing keeps its push', () => {
  const { report, draw, sent, state } = setup();
  report('alert-1');
  draw();
  state.visible = false;
  draw();
  assert.deepEqual(sent, []);
});

test('a failed report is ignored', async () => {
  const { report, draw } = setup({ send: () => Promise.reject(new Error('offline')) });
  report('alert-1');
  draw();
  draw();
  await new Promise((resolve) => setTimeout(resolve, 0));
});

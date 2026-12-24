// In the phone app a push that arrives while the app is open is shown as a second bar at the bottom, with the text
// of the banner. The app draws that bar itself, so the page cannot hide it. Instead the page reports each alert it
// shows, and the server leaves this phone out of the alert's push, which waits a moment for the report
// (GamePushOutbox). Without a report, the push goes out as usual.

/**
 * Reports a shown alert once the page has really drawn it. A page in the background draws nothing, so its phone
 * keeps its push. Best effort: a lost report only means that the push arrives as well.
 */
export const createShownGameAlertReport =
  ({ isPhoneApp, getToken, isVisible, nextFrame, send }) =>
  (alertId) => {
    if (!isPhoneApp || !getToken()) return;
    // The first frame may start before the banner is in it; the second follows the first one's drawing.
    nextFrame(() =>
      nextFrame(() => {
        const token = getToken();
        if (token && isVisible()) Promise.resolve(send({ alertId, token })).catch(() => {});
      }),
    );
  };

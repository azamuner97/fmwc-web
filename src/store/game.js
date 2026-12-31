import { createSlice } from '@reduxjs/toolkit';
import { gameAccountKey, gameMemberKey } from '../game/gameView.js';
import { newerTransport } from '../game/transportView.js';
import { sessionActions } from './session.js';

// The signed-in account's game view (data model 2): the computed status of /api/game-status, which also names the
// account's membership (session, member, role and number), and the member's requests, timetable pings, (players,
// supporters and hunters) jokers and (players, supporters and spectators) rides and visits to buildings, `transport`.
// `transportQueue` are the taps on rides and buildings that wait on this phone (transportQueue.js), null without any.
// `key` identifies the account the data belongs to; answers for another account are ignored, so one account's data
// never shows for another. Details belong to the member the status names (`memberKey`); a different member clears
// them.
// `membership` is 'unknown' until the first status answer, then 'member' or 'none' (the server answered 403). With
// 'none', `noGame` holds the name and closing time of the account's last session if that is closed, else it is empty.
// `silentChanges` counts the changes the server announced that the status does not show, such as another phone that
// sends for the member now.
const initialState = {
  key: null,
  membership: 'unknown',
  noGame: null,
  loaded: false,
  detailsLoaded: false,
  error: null,
  statusError: null,
  status: null,
  requests: [],
  jokers: null,
  timetable: [],
  transport: null,
  transportQueue: null,
  offsetMs: 0,
  refreshedAt: null,
  silentChanges: 0,
};

const clearDetails = (state) => {
  state.detailsLoaded = false;
  state.error = null;
  state.requests = [];
  state.jokers = null;
  state.timetable = [];
  state.transport = null;
  state.transportQueue = null;
};

const { reducer, actions } = createSlice({
  name: 'game',
  initialState,
  reducers: {
    refresh(state, action) {
      const { key, memberKey, requests, jokers, timetable, transport } = action.payload;
      if (key !== state.key || !memberKey || memberKey !== gameMemberKey(state.status)) return;
      state.detailsLoaded = true;
      state.loaded = true;
      state.error = null;
      state.requests = requests;
      state.jokers = jokers;
      state.timetable = timetable ?? [];
      state.transport = newerTransport(state.transport, transport ?? null);
    },
    // The answer to the member's own tap shows at once, before the next read.
    refreshTransport(state, action) {
      const { key, memberKey, transport } = action.payload;
      if (key !== state.key || !memberKey || memberKey !== gameMemberKey(state.status)) return;
      state.transport = newerTransport(state.transport, transport);
    },
    queueChanged(state, action) {
      const { key, memberKey, queue } = action.payload;
      if (key !== state.key || !memberKey || memberKey !== gameMemberKey(state.status)) return;
      state.transportQueue = queue;
    },
    refreshStatus(state, action) {
      const { key, status, offsetMs, refreshedAt, announced } = action.payload;
      if (key !== state.key) return;
      const sameMember = gameMemberKey(state.status) === gameMemberKey(status);
      if (!sameMember) clearDetails(state);
      // The hash covers the role, control and projection; an unchanged one keeps the stored status, so views
      // derived from it (such as the map filter) are not recomputed.
      if (!sameMember || !status.hash || state.status?.hash !== status.hash) {
        state.status = status;
      } else if (announced) {
        state.silentChanges += 1;
      }
      state.membership = 'member';
      state.noGame = null;
      state.loaded = state.detailsLoaded;
      state.statusError = null;
      state.offsetMs = offsetMs;
      state.refreshedAt = refreshedAt;
    },
    noMembership(state, action) {
      if (action.payload.key !== state.key) return undefined;
      const { noGame } = action.payload;
      return { ...initialState, key: state.key, membership: 'none', noGame };
    },
    failed(state, action) {
      if (action.payload.key !== state.key) return;
      if (action.payload.memberKey && action.payload.memberKey !== gameMemberKey(state.status))
        return;
      state.error = action.payload.message || 'Error';
    },
    statusFailed(state, action) {
      if (action.payload.key !== state.key) return;
      state.statusError = action.payload.message || 'Error';
    },
  },
  // At once with the account, so that no page ever shows another one's game, or the old one of the same account.
  extraReducers: (builder) =>
    builder.addCase(sessionActions.updateUser, (state, action) => {
      const key = gameAccountKey(action.payload);
      return key === state.key ? undefined : { ...initialState, key };
    }),
});

export { actions as gameActions, reducer as gameReducer };

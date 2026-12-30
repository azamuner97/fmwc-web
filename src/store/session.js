import { createSlice, original } from '@reduxjs/toolkit';

// The server leaves a last location out of its list once the fix is older than this (`database.positionPeriod`).
const positionPeriodMs = 90 * 24 * 60 * 60 * 1000;

const defaultLiveFilter = () => ({
  statuses: [],
  groups: [],
  geofences: [],
});

const { reducer, actions, caseReducers } = createSlice({
  name: 'session',
  initialState: {
    server: null,
    user: null,
    socket: null,
    includeLogs: false,
    logs: [],
    positions: {},
    requestedPositions: {},
    history: {},
    liveFilter: defaultLiveFilter(),
    liveFilterMap: false,
  },
  reducers: {
    removeDeviceData(state, action) {
      delete state.positions[action.payload];
      delete state.history[action.payload];
    },
    pruneDeviceAccess(state, action) {
      const allowed = new Set(action.payload);
      for (const deviceId of new Set([
        ...Object.keys(state.positions),
        ...Object.keys(state.history),
      ])) {
        if (!allowed.has(Number(deviceId))) {
          delete state.positions[deviceId];
          delete state.history[deviceId];
        }
      }
    },
    updateServer(state, action) {
      state.server = action.payload;
    },
    updateUser(state, action) {
      const currentUserId = state.user?.id ?? null;
      const nextUserId = action.payload?.id ?? null;
      state.user = action.payload;
      if (currentUserId !== nextUserId) {
        state.liveFilter = defaultLiveFilter();
        state.liveFilterMap = false;
      }
    },
    // The groups and geofences of a filter belong to the game that has ended.
    resetLiveFilter(state) {
      state.liveFilter = defaultLiveFilter();
      state.liveFilterMap = false;
    },
    updateLiveFilter(state, action) {
      state.liveFilter = action.payload;
    },
    updateLiveFilterMap(state, action) {
      state.liveFilterMap = action.payload;
    },
    updateSocket(state, action) {
      state.socket = action.payload;
    },
    enableLogs(state, action) {
      state.includeLogs = action.payload;
      if (!action.payload) {
        state.logs = [];
      }
    },
    updateLogs(state, action) {
      state.logs.push(...action.payload);
    },
    updatePositions(state, action) {
      const liveRoutes =
        state.user.attributes.mapLiveRoutes || state.server.attributes.mapLiveRoutes || 'none';
      const liveRoutesLimit =
        state.user.attributes['web.liveRouteLength'] ||
        state.server.attributes['web.liveRouteLength'] ||
        10;
      action.payload.forEach((position) => {
        state.positions[position.deviceId] = position;
        if (liveRoutes !== 'none') {
          const route = state.history[position.deviceId] || [];
          const last = route.at(-1);
          if (!last || (last[0] !== position.longitude && last[1] !== position.latitude)) {
            state.history[position.deviceId] = [
              ...route.slice(1 - liveRoutesLimit),
              [position.longitude, position.latitude],
            ];
          }
        } else {
          state.history = {};
        }
      });
    },
    // A reload of all positions starts. What is held then is kept to tell at its end which ones arrived meanwhile.
    requestPositions(state) {
      state.requestedPositions = state.positions;
    },
    // The answer to it: `devices` and their `positions`. A device without one has no last location any more, or one
    // that is too old for the list, as that of a tracker with a wrong clock; only the latter stays.
    refreshPositions(state, action) {
      const { devices, positions, now } = action.payload;
      const { positions: held, requestedPositions: requested } = original(state);
      const arrived = (deviceId) => held[deviceId] && held[deviceId] !== requested[deviceId];
      const answered = new Set(positions.map((position) => position.deviceId));
      devices.forEach(({ id, positionId }) => {
        if (!held[id] || answered.has(id) || arrived(id)) return;
        if (positionId && now - Date.parse(held[id].fixTime) > positionPeriodMs) return;
        delete state.positions[id];
        delete state.history[id];
      });
      caseReducers.updatePositions(state, {
        payload: positions.filter((position) => !arrived(position.deviceId)),
      });
    },
  },
});

export { actions as sessionActions };
export { reducer as sessionReducer };

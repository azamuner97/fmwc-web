// The coloured cards that say what a marker is. Text and colour always go together, never the colour alone. The
// colours hold white text in the light and the dark theme.
export const markerCards = {
  // The own tracker: what reached the server.
  server: { color: '#1565c0', text: 'gameCardServer' },
  // The own last ping that other groups received.
  sent: { color: '#6a1b9a', text: 'gameCardSent' },
  // Somebody else's real tracker.
  live: { color: '#00796b', text: 'gameCardLive' },
  // Somebody else's last sent location; `pingTo` names its audience ({audience}), for administrators.
  ping: { color: '#616161', text: 'gameCardPing' },
  pingTo: { color: '#616161', text: 'gameCardPingTo' },
};

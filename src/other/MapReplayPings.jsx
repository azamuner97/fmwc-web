import { useEffect, useMemo, useState } from 'react';
import { sentMarkers } from '../game/sentPings';
import MapSentPings from '../map/MapSentPings';
import SentPingsPanel from '../map/SentPingsPanel';
import { createReplayPingSnapshots } from './replayUtils';

/** The pings of the replay's ping tracks at its time; a tapped marker keeps showing the last ping of its groups. */
const MapReplayPings = ({ tracks, currentTime, hidden, onSelect, bottomOffset }) => {
  const [selected, setSelected] = useState([]);

  const pingsAt = useMemo(() => createReplayPingSnapshots(tracks), [tracks]);
  const pings = pingsAt(currentTime);
  const markers = useMemo(() => sentMarkers(pings), [pings]);

  useEffect(() => {
    if (hidden || !tracks.length) setSelected([]);
  }, [hidden, tracks]);

  const shown = pings.filter((ping) =>
    ping.audiences.some((audience) => selected.includes(audience)),
  );
  return (
    <>
      <MapSentPings
        markers={markers}
        onClick={(tapped) => {
          onSelect();
          setSelected(tapped.flatMap((ping) => ping.audiences));
        }}
      />
      {shown.length > 0 && !hidden && (
        <SentPingsPanel pings={shown} onClose={() => setSelected([])} bottomOffset={bottomOffset} />
      )}
    </>
  );
};

export default MapReplayPings;

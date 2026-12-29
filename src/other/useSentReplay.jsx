import { useCallback } from 'react';
import { useSelector } from 'react-redux';
import { useSearchParams } from 'react-router-dom';
import { Checkbox, FormControlLabel } from '@mui/material';
import fetchOrThrow from '../common/util/fetchOrThrow';
import { gameMemberKey, gameMembershipKnown, holdsJokers } from '../game/gameView';
import { readSentPositions, sentPositionsUrl } from '../game/sentPings';
import SentPingsInfo from '../game/SentPingsInfo';
import useGameMembership from '../game/useGameMembership';
import useGameTranslation from '../game/useGameTranslation';
import { updateReportParams } from '../reports/components/ReportFilter';
import { buildReplayPingTrack, validateReplayRange } from './replayUtils';

const PARAM = 'sentPings';
// How far before the period the pings are read that still apply at its start.
const LEAD_TIME = 24 * 60 * 60 * 1000;

/**
 * The own sent pings as a track of the replay, for players and supporters: whether they can be and are chosen, whether
 * nothing else is, whether the page must wait to know the member, and `load(from, to)` for the ping tracks of a period
 * (none when they are not chosen).
 */
const useSentReplay = () => {
  const [searchParams] = useSearchParams();
  const membership = useGameMembership();
  const wanted = searchParams.has(PARAM);
  const waiting = useSelector(
    (state) => wanted && !gameMembershipKnown(state.session.user, state.game),
  );
  const available = holdsJokers(membership?.role);
  const memberKey = gameMemberKey(membership);
  const chosen = wanted && available;

  const load = useCallback(
    async (from, to) => {
      if (!chosen) return [];
      // With at most 48 hours of replay this stays well within the 7 days the server answers at once.
      const { fromTime, toTime } = validateReplayRange(from, to);
      const response = await fetchOrThrow(
        sentPositionsUrl(new Date(fromTime - LEAD_TIME).toISOString(), to),
        { cache: 'no-store' },
      );
      const pings = readSentPositions(await response.json());
      if (!pings) throw new Error('Invalid sent pings');
      const track = buildReplayPingTrack('sent', pings, fromTime, toTime);
      return track.channels.size ? [{ ...track, memberKey }] : [];
    },
    [chosen, memberKey],
  );

  return {
    available,
    chosen,
    waiting,
    onlySent: chosen && !searchParams.has('deviceId') && !searchParams.has('groupId'),
    memberKey,
    load,
  };
};

/** The choice of the own sent pings beside the devices. */
export const SentReplayChoice = () => {
  const t = useGameTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  return (
    <div>
      <FormControlLabel
        control={
          <Checkbox
            checked={searchParams.has(PARAM)}
            onChange={(event) =>
              updateReportParams(
                searchParams,
                setSearchParams,
                PARAM,
                event.target.checked ? ['true'] : [],
              )
            }
          />
        }
        label={t('gameSentTitle')}
        sx={{ mr: 0.5 }}
      />
      <SentPingsInfo />
    </div>
  );
};

export default useSentReplay;

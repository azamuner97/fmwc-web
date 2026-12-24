import { useId } from 'react';
import { SvgIcon } from '@mui/material';

// The jokers' icons as Traccar Tool draws them (ui/live_session/joker_icons.py, the same 22-point grid): change
// both together. `cut` holds what is taken out of the shapes in `base`; `top` lies above the cut.
const pin = (x) => (
  <path
    d={`M${x + 12.871} 12.812A7 7 0 1 0 ${x + 1.129} 12.812M${x + 13} 13L${x + 7} 21L${x + 1} 13`}
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  />
);

const person = (x) => (
  <>
    <circle cx={x} cy="7" r="2" />
    <path d={`M${x - 4} 14A4 4 0 0 1 ${x + 4} 14Z`} />
  </>
);

const shapes = {
  // Regeneration: two circular arrows around a heart whose plus is cut out.
  break: {
    base: (
      <>
        <path
          d="M18.372 5.838A9 9 0 0 0 3.206 6.5M3.628 16.162A9 9 0 0 0 18.794 15.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        />
        <path d="M21 3L20 9L15 7ZM1 19L2 13L7 15ZM5 11H17L11 17Z" />
        <circle cx="8" cy="10" r="3" />
        <circle cx="14" cy="10" r="3" />
      </>
    ),
    cut: <path d="M11 9V13M9 11H13" stroke="black" strokeLinecap="round" />,
  },
  // Hunter alarm: a radar with two rings, a centre and a sweep line.
  hunterProximity: {
    base: (
      <>
        <g fill="none" stroke="currentColor">
          <circle cx="11" cy="11" r="9" strokeWidth="2" />
          <circle cx="11" cy="11" r="5" />
          <path d="M11 11L17 4" strokeWidth="2" strokeLinecap="round" />
        </g>
        <circle cx="11" cy="11" r="2" />
      </>
    ),
  },
  // A position in disguise: a map pin wearing a mask.
  fakePing: {
    base: (
      <>
        {pin(4)}
        <circle cx="8.5" cy="9.5" r="2.5" />
        <circle cx="13.5" cy="9.5" r="2.5" />
        <path d="M8 7H14V10H8Z" />
      </>
    ),
    cut: (
      <>
        <circle cx="9" cy="9" r="1" fill="black" />
        <circle cx="13" cy="9" r="1" fill="black" />
      </>
    ),
  },
  // The hunters' positions: a map pin holding a person.
  hunterPositions: {
    base: (
      <>
        {pin(4)}
        {person(11)}
      </>
    ),
  },
  // The hunters' positions for the group: the same pin, and a G with a gap around it.
  groupHunterPing: {
    base: (
      <>
        {pin(1)}
        {person(8)}
      </>
    ),
    cut: <circle cx="16" cy="16" r="6" fill="black" />,
    top: (
      <g fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M18.828 13.172A4 4 0 1 0 20 16" />
        <path d="M17 16H20" strokeLinecap="round" />
      </g>
    ),
  },
};

/** The icon of a joker type, in the text colour like every other icon; nothing for an unknown type. */
const JokerIcon = ({ type, ...props }) => {
  const maskId = useId();
  const shape = shapes[type];
  if (!shape) return null;
  return (
    <SvgIcon viewBox="0 0 22 22" {...props}>
      {shape.cut && (
        <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="22" height="22">
          <rect width="22" height="22" fill="white" />
          {shape.cut}
        </mask>
      )}
      <g mask={shape.cut ? `url(#${maskId})` : undefined}>{shape.base}</g>
      {shape.top}
    </SvgIcon>
  );
};

export default JokerIcon;

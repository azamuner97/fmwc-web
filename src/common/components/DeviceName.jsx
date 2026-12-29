import { Box } from '@mui/material';
import MarkerCard from './MarkerCard';
import { useDeviceCard } from '../util/useDeviceCards';

/** A device's name with its card, which moves to a line of its own when both do not fit. */
const DeviceName = ({ device }) => {
  const card = useDeviceCard(device);
  return (
    <Box
      sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 1, minWidth: 0 }}
    >
      <span>{device.name}</span>
      {card && <MarkerCard {...card} />}
    </Box>
  );
};

export default DeviceName;

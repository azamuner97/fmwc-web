import ApartmentIcon from '@mui/icons-material/Apartment';
import LocalTaxiIcon from '@mui/icons-material/LocalTaxi';
import ThumbUpIcon from '@mui/icons-material/ThumbUp';
import TramIcon from '@mui/icons-material/Tram';

const icons = {
  publicTransport: TramIcon,
  taxi: LocalTaxiIcon,
  hitchhiking: ThumbUpIcon,
  building: ApartmentIcon,
};

/** The icon of an entry type, in the text colour; nothing for an unknown type. */
const TransportIcon = ({ type, ...props }) => {
  const Icon = icons[type];
  return Icon ? <Icon {...props} /> : null;
};

export default TransportIcon;

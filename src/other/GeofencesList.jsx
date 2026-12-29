import { Fragment } from 'react';
import { useSelector } from 'react-redux';
import { makeStyles } from 'tss-react/mui';
import { Divider, List, ListItemButton, ListItemText } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';

import CollectionActions from '../settings/components/CollectionActions';
import { useTranslation } from '../common/components/LocalizationProvider';
import { isExportable } from '../common/util/geofences';
import useExportGeofences from '../common/util/useExportGeofences';
import useRefreshGeofences from '../common/util/useRefreshGeofences';

const useStyles = makeStyles()(() => ({
  list: {
    flexGrow: 1,
    overflow: 'auto',
  },
}));

const GeofencesList = ({ onGeofenceSelected }) => {
  const { classes } = useStyles();
  const t = useTranslation();

  const items = useSelector((state) => state.geofences.items);

  const refreshGeofences = useRefreshGeofences();
  const exportGeofences = useExportGeofences();

  const exportAction = {
    key: 'export',
    title: t('reportExport'),
    icon: <DownloadIcon fontSize="small" />,
    handler: (id) => exportGeofences([id]),
  };

  return (
    <List className={classes.list}>
      {Object.values(items).map((item, index, list) => (
        <Fragment key={item.id}>
          <ListItemButton key={item.id} onClick={() => onGeofenceSelected(item.id)}>
            <ListItemText primary={item.name} />
            <CollectionActions
              itemId={item.id}
              editPath="/settings/geofence"
              endpoint="geofences"
              onReload={refreshGeofences}
              customActions={isExportable(item) ? [exportAction] : undefined}
            />
          </ListItemButton>
          {index < list.length - 1 ? <Divider /> : null}
        </Fragment>
      ))}
    </List>
  );
};

export default GeofencesList;

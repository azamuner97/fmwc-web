import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Divider, Typography, IconButton, Toolbar, Paper } from '@mui/material';
import Tooltip from '@mui/material/Tooltip';
import { makeStyles } from 'tss-react/mui';
import DownloadIcon from '@mui/icons-material/Download';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { useNavigate } from 'react-router-dom';
import MapView from '../map/core/MapView';
import MapCurrentLocation from '../map/MapCurrentLocation';
import MapGeofenceEdit from '../map/draw/MapGeofenceEdit';
import GeofencesList from './GeofencesList';
import { useTranslation } from '../common/components/LocalizationProvider';
import MapGeocoder from '../map/control/MapGeocoder';
import { errorsActions } from '../store';
import MapScale from '../map/MapScale';
import BackIcon from '../common/components/BackIcon';
import fetchOrThrow from '../common/util/fetchOrThrow';
import { isExportable, isKml, kmlUploadUrl, uploadFiles } from '../common/util/geofences';
import useExportGeofences from '../common/util/useExportGeofences';
import useRefreshGeofences from '../common/util/useRefreshGeofences';
import useGameTranslation from '../game/useGameTranslation';

const useStyles = makeStyles()((theme) => ({
  root: {
    height: '100%',
    display: 'flex',
    flexDirection: 'column',
  },
  content: {
    flexGrow: 1,
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'row',
    [theme.breakpoints.down('sm')]: {
      flexDirection: 'column-reverse',
    },
  },
  drawer: {
    display: 'flex',
    flexDirection: 'column',
    [theme.breakpoints.up('sm')]: {
      width: theme.dimensions.drawerWidthDesktop,
    },
    [theme.breakpoints.down('sm')]: {
      height: theme.dimensions.drawerHeightPhone,
    },
  },
  mapContainer: {
    flexGrow: 1,
  },
  title: {
    flexGrow: 1,
  },
  fileInput: {
    display: 'none',
  },
}));

const GeofencesPage = () => {
  const { classes } = useStyles();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const t = useTranslation();

  const [selectedGeofenceId, setSelectedGeofenceId] = useState();

  const gameT = useGameTranslation();
  const geofences = useSelector((state) => state.geofences.items);
  const exportableIds = Object.values(geofences)
    .filter(isExportable)
    .map((geofence) => geofence.id);
  const refreshGeofences = useRefreshGeofences();
  const exportGeofences = useExportGeofences();

  const uploadKml = async (file) => {
    const response = await fetchOrThrow(kmlUploadUrl(file.name), {
      method: 'POST',
      headers: { 'Content-Type': 'application/vnd.google-earth.kml+xml' },
      body: file,
    });
    return response.json();
  };

  const uploadGpx = async (file) => {
    const xml = new DOMParser().parseFromString(await file.text(), 'text/xml');
    const segment = xml.getElementsByTagName('trkseg')[0];
    if (!segment) {
      throw new Error(t('sharedNoData'));
    }
    const coordinates = Array.from(segment.getElementsByTagName('trkpt'))
      .map((point) => `${point.getAttribute('lat')} ${point.getAttribute('lon')}`)
      .join(', ');
    const area = `LINESTRING (${coordinates})`;
    const response = await fetchOrThrow('/api/geofences', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: t('sharedGeofence'), area }),
    });
    return [await response.json()];
  };

  const handleFiles = async (event) => {
    const files = Array.from(event.target.files);
    // Choosing the same file again must count as a change.
    event.target.value = '';
    const { created, errors } = await uploadFiles(files, (file) =>
      isKml(file.name) ? uploadKml(file) : uploadGpx(file),
    );
    errors.forEach((error) => dispatch(errorsActions.push(error)));
    refreshGeofences();
    if (created.length === 1) {
      navigate(`/settings/geofence/${created[0].id}`);
    }
  };

  return (
    <div className={classes.root}>
      <div className={classes.content}>
        <Paper square className={classes.drawer}>
          <Toolbar>
            <IconButton edge="start" sx={{ mr: 2 }} onClick={() => navigate(-1)}>
              <BackIcon />
            </IconButton>
            <Typography variant="h6" className={classes.title}>
              {t('sharedGeofences')}
            </Typography>
            <Tooltip title={gameT('gameFieldExportAll')}>
              <span>
                <IconButton
                  disabled={!exportableIds.length}
                  onClick={() => exportGeofences(exportableIds)}
                >
                  <DownloadIcon />
                </IconButton>
              </span>
            </Tooltip>
            <label htmlFor="upload-geofences">
              <input
                accept=".gpx,.kml"
                multiple
                id="upload-geofences"
                type="file"
                className={classes.fileInput}
                onChange={handleFiles}
              />
              <IconButton edge="end" component="span" onClick={() => {}}>
                <Tooltip title={t('sharedUpload')}>
                  <UploadFileIcon />
                </Tooltip>
              </IconButton>
            </label>
          </Toolbar>
          <Divider />
          <GeofencesList onGeofenceSelected={setSelectedGeofenceId} />
        </Paper>
        <div className={classes.mapContainer}>
          <MapView>
            <MapGeofenceEdit selectedGeofenceId={selectedGeofenceId} />
          </MapView>
          <MapScale />
          <MapCurrentLocation />
          <MapGeocoder />
        </div>
      </div>
    </div>
  );
};

export default GeofencesPage;

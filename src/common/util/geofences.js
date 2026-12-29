import { parse } from 'wellknown';
import errorText from './errorText.js';
import fetchOrThrow from './fetchOrThrow.js';

// What the server writes on a geofence for its playing field; nothing to edit by hand.
const FIELD_ATTRIBUTES = ['traccarToolFieldState', 'traccarToolFieldFrom', 'traccarToolFieldRoles'];

/** Administrators see every geofence, also those that were uploaded with another account. */
export const geofencesUrl = (user) =>
  user?.administrator ? '/api/geofences?all=true' : '/api/geofences';

let started = 0;
let answered = 0;

/** The geofences of `user`, or null when a request that began later was answered first: they are newer. */
export const loadGeofences = async (user, init) => {
  started += 1;
  const number = started;
  const response = await fetchOrThrow(geofencesUrl(user), init);
  const geofences = await response.json();
  if (number < answered) {
    return null;
  }
  answered = number;
  return geofences;
};

/** `name`, else "name (2)", "name (3)", ... until no geofence has it; as on the server, case makes no difference. */
export const freeName = (name, geofences) => {
  const taken = new Set(geofences.map((geofence) => geofence.name.toLowerCase()));
  let result = name;
  for (let number = 2; taken.has(result.toLowerCase()); number += 1) {
    result = `${name} (${number})`;
  }
  return result;
};

/** Only a polygon of one ring can be exported: no line, circle or polygon with a hole. */
export const isExportable = (geofence) => {
  const geometry = parse(geofence.area);
  return geometry?.type === 'Polygon' && geometry.coordinates.length === 1;
};

/** One KML file with these geofences. */
export const geofenceExportUrl = (ids) =>
  `/api/geofences/kml?${new URLSearchParams(ids.map((id) => ['id', id]))}`;

export const isKml = (fileName) => /\.kml$/i.test(fileName);

/** The server names a polygon without a name of its own after the file. */
export const kmlUploadUrl = (fileName) =>
  `/api/geofences/kml?name=${encodeURIComponent(fileName.replace(/\.kml$/i, ''))}`;

/**
 * Uploads the files one after the other with `upload`, which answers with a file's new geofences. A file that fails
 * does not stop the others; its error is one line with the file's name.
 */
export const uploadFiles = async (files, upload) => {
  const created = [];
  const errors = [];
  for (const file of files) {
    try {
      created.push(...(await upload(file)));
    } catch (error) {
      errors.push(`${file.name}: ${errorText(error.message)}`);
    }
  }
  return { created, errors };
};

/** A geofence's attributes as `[of its playing field, all others]`. */
export const splitFieldAttributes = (attributes = {}) => {
  const entries = Object.entries(attributes);
  return [true, false].map((field) =>
    Object.fromEntries(entries.filter(([key]) => FIELD_ATTRIBUTES.includes(key) === field)),
  );
};

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  freeName,
  geofenceExportUrl,
  geofencesUrl,
  isExportable,
  isKml,
  kmlUploadUrl,
  loadGeofences,
  splitFieldAttributes,
  uploadFiles,
} from './geofences.js';

test('only administrators load every geofence', () => {
  assert.equal(geofencesUrl({ administrator: true }), '/api/geofences?all=true');
  assert.equal(geofencesUrl({ administrator: false, userLimit: -1 }), '/api/geofences');
  assert.equal(geofencesUrl(null), '/api/geofences');
});

test('an answer that is overtaken by a later request is dropped', async () => {
  const pending = [];
  const { fetch } = globalThis;
  globalThis.fetch = (url) =>
    new Promise((resolve) => {
      pending.push((names) => resolve({ ok: true, json: async () => names }));
      assert.equal(url, '/api/geofences');
    });
  try {
    const [first, second, third] = [loadGeofences(null), loadGeofences(null), loadGeofences(null)];
    pending[1](['new']);
    assert.deepEqual(await second, ['new']);
    pending[0](['old']);
    assert.equal(await first, null);
    pending[2](['newest']);
    assert.deepEqual(await third, ['newest']);
  } finally {
    globalThis.fetch = fetch;
  }
});

test('a new geofence gets the first name that none has', () => {
  const named = (...names) => names.map((name) => ({ name }));
  assert.equal(freeName('Geofence', []), 'Geofence');
  assert.equal(freeName('Geofence', named('Zone 1')), 'Geofence');
  assert.equal(freeName('Geofence', named('Geofence')), 'Geofence (2)');
  assert.equal(freeName('Geofence', named('Geofence (2)', 'Geofence')), 'Geofence (3)');
  assert.equal(freeName('Geofence', named('Geofence', 'Geofence (3)')), 'Geofence (2)');
  assert.equal(freeName('Geofence', named('geofence', 'GEOFENCE (2)')), 'Geofence (3)');
});

test('only polygons of one ring can be exported', () => {
  const exportable = (area) => isExportable({ area });
  assert.equal(exportable('POLYGON ((47.1 8.5, 47.2 8.5, 47.2 8.6, 47.1 8.5))'), true);
  assert.equal(exportable('POLYGON((47.1 8.5,47.2 8.5,47.2 8.6,47.1 8.5))'), true);
  assert.equal(
    exportable('POLYGON ((47 8, 48 8, 48 9, 47 8), (47.5 8.5, 47.6 8.5, 47.6 8.6, 47.5 8.5))'),
    false,
  );
  assert.equal(exportable('LINESTRING (47.1 8.5, 47.2 8.5)'), false);
  assert.equal(exportable('CIRCLE (47.1 8.5, 50)'), false);
});

test('the export names every geofence', () => {
  assert.equal(geofenceExportUrl([41]), '/api/geofences/kml?id=41');
  assert.equal(geofenceExportUrl([41, 44]), '/api/geofences/kml?id=41&id=44');
});

test('a KML upload carries the file name without its extension', () => {
  assert.equal(isKml('Zone.KML'), true);
  assert.equal(isKml('track.gpx'), false);
  assert.equal(
    kmlUploadUrl('Zone 2 & Süd.v1.KML'),
    '/api/geofences/kml?name=Zone%202%20%26%20S%C3%BCd.v1',
  );
});

test('a file that fails is reported with its name and does not stop the others', async () => {
  const tried = [];
  const result = await uploadFiles(
    [{ name: 'a.kml' }, { name: 'hole.kml' }, { name: 'c.kml' }],
    async (file) => {
      tried.push(file.name);
      if (file.name === 'hole.kml') {
        throw new Error(
          'jakarta.ws.rs.BadRequestException: Polygon 1 (hole) has a hole.\n\tat org.traccar.game.GameErrors',
        );
      }
      return file.name === 'a.kml' ? [{ id: 1 }, { id: 2 }] : [{ id: 3 }];
    },
  );
  assert.deepEqual(tried, ['a.kml', 'hole.kml', 'c.kml']);
  assert.deepEqual(result, {
    created: [{ id: 1 }, { id: 2 }, { id: 3 }],
    errors: ['hole.kml: Polygon 1 (hole) has a hole.'],
  });
});

test("a playing field's attributes are kept apart from the editable ones", () => {
  assert.deepEqual(
    splitFieldAttributes({
      color: '#ff0000',
      traccarToolFieldState: 'shown',
      traccarToolFieldFrom: '2026-12-28T17:00:00Z',
      traccarToolFieldRoles: 'player',
      hide: false,
    }),
    [
      {
        traccarToolFieldState: 'shown',
        traccarToolFieldFrom: '2026-12-28T17:00:00Z',
        traccarToolFieldRoles: 'player',
      },
      { color: '#ff0000', hide: false },
    ],
  );
  assert.deepEqual(splitFieldAttributes(undefined), [{}, {}]);
});

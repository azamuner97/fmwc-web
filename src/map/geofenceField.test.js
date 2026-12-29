import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { gameTranslator } from '../game/gameText.js';
import { formatClock } from '../game/gameView.js';
import { fieldFeature } from './geofenceField.js';

const locale = (name) =>
  JSON.parse(readFileSync(new URL(`../resources/l10n/${name}.json`, import.meta.url), 'utf8'));
const en = locale('en');
const de = locale('de');
const translator = (texts, groups) => gameTranslator((key) => texts[key] ?? key, groups);
const t = translator(en);
const german = translator(de, { player: 'Anarchist:innen', supporter: 'Helfer:innen' });

// Built from local time, so that "today" holds in any time zone.
const NOW = new Date(2026, 11, 28, 14, 0).getTime();
const TODAY = new Date(2026, 11, 28, 18, 0).toISOString();
const TOMORROW = new Date(2026, 11, 29, 18, 0).toISOString();

const feature = () => ({
  id: 41,
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [] },
  properties: { name: 'Zone 2', color: '#000', width: 2, opacity: 1 },
});
const shown = (changes = {}) => ({
  traccarToolFieldState: 'shown',
  traccarToolFieldFrom: TODAY,
  traccarToolFieldRoles: 'player,supporter',
  ...changes,
});
const active = (changes = {}) => ({
  traccarToolFieldState: 'active',
  traccarToolFieldRoles: 'player,supporter',
  ...changes,
});
const properties = (attributes, options = {}) =>
  fieldFeature(feature(), attributes, { t, now: NOW, ...options }).properties;

test('a geofence that is no playing field stays as it is', () => {
  for (const attributes of [{}, { color: '#f00' }, { traccarToolFieldState: 'hidden' }]) {
    const original = feature();
    assert.equal(fieldFeature(original, attributes, { t, now: NOW }), original);
  }
});

test('a shown field of the member is dashed and says from when it applies', () => {
  assert.deepEqual(properties(shown(), { role: 'player' }), {
    name: `Zone 2 · from ${formatClock(TODAY)}`,
    color: '#000',
    width: 2,
    opacity: 1,
    dashed: true,
    fillOpacity: 0.05,
  });
  assert.equal(
    properties(shown(), { t: german, role: 'supporter' }).name,
    `Zone 2 · ab ${formatClock(TODAY)}`,
  );
});

test('a start on another day carries its date', () => {
  const date = new Date(TOMORROW).toLocaleString(undefined, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  assert.notEqual(date, formatClock(TOMORROW));
  assert.equal(
    properties(shown({ traccarToolFieldFrom: TOMORROW }), { role: 'player' }).name,
    `Zone 2 · from ${date}`,
  );
});

test('without a start time a shown field has only its name', () => {
  for (const from of [undefined, 'soon']) {
    const result = properties(shown({ traccarToolFieldFrom: from }), { role: 'player' });
    assert.equal(result.name, 'Zone 2');
    assert.equal(result.dashed, true);
  }
});

test('an active field is drawn as any geofence', () => {
  assert.deepEqual(
    properties(active({ traccarToolFieldFrom: TODAY }), { role: 'player' }),
    feature().properties,
  );
});

test("another group's field names its groups and has a quieter line", () => {
  const hunter = properties(shown(), { t: german, role: 'hunter' });
  assert.equal(
    hunter.name,
    `Zone 2 · ab ${formatClock(TODAY)} · für die Anarchist:innen und Helfer:innen`,
  );
  assert.equal(hunter.opacity, 0.5);
  const applied = properties(active({ traccarToolFieldRoles: 'hunter' }), { role: 'player' });
  assert.equal(applied.name, 'Zone 2 · for hunters');
  assert.equal(applied.opacity, 0.5);
  assert.equal(applied.dashed, undefined);
});

test('administrators and spectators always see whose field it is, at full strength', () => {
  for (const role of [null, 'spectator']) {
    const result = properties(active(), { role });
    assert.equal(result.name, 'Zone 2 · for players and supporters');
    assert.equal(result.opacity, 1);
  }
});

test('a field that applies to nobody names no group', () => {
  const result = properties(shown({ traccarToolFieldRoles: undefined }), { role: 'hunter' });
  assert.equal(result.name, `Zone 2 · from ${formatClock(TODAY)}`);
  assert.equal(result.opacity, 0.5);
});

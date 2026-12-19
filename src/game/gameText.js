// Display helpers shared by the Game page's views.

import { fillText, jokerDurationText } from './gameView.js';

export const capitalized = (value) =>
  String(value).charAt(0).toUpperCase() + String(value).slice(1);

const roleKeys = new Map([
  ['player', 'gameParticipantPlayer'],
  ['supporter', 'gameParticipantSupporter'],
  ['hunter', 'gameParticipantHunter'],
]);

// Each role's placeholder in game texts ({hunters}, capitalised {Hunters}) and its plural role word.
const groupWords = [
  ['hunter', 'hunters', 'gameRoleHunters'],
  ['player', 'players', 'gameRolePlayers'],
  ['supporter', 'supporters', 'gameRoleSupporters'],
];

/** A joker duration as text ("20 min", "45 s", "1:30 min"), with `t` from useGameTranslation; empty for none. */
export const durationLabel = (t, seconds) => {
  const text = jokerDurationText(seconds);
  return text ? t(text.key, text.values) : '';
};

/** The group names /api/game-status reports ({ player, supporter, hunter }), trimmed; blank ones are left out. */
export const gameGroups = (value) =>
  Object.fromEntries(
    groupWords
      .map(([role]) => [role, typeof value?.[role] === 'string' ? value[role].trim() : ''])
      .filter(([, name]) => name),
  );

/**
 * A game translator over `text(key)` (a raw text): the session's group names fill the {hunters}, {players} and
 * {supporters} placeholders (capitalised {Hunters}, ... at the start of a sentence); without a group name the role
 * word does. `translate.groups` keeps the names for member labels.
 */
export const gameTranslator = (text, groups) => {
  const names = gameGroups(groups);
  const words = {};
  for (const [role, placeholder, key] of groupWords) {
    words[placeholder] = names[role] ?? text(key);
    words[capitalized(placeholder)] = names[role] ?? capitalized(text(key));
  }
  const translate = (key, values) => fillText(text(key), { ...words, ...values });
  translate.groups = names;
  return translate;
};

/** A member's role as text, the fallback of a group name. */
export const roleText = (t, role) => (roleKeys.has(role) ? t(roleKeys.get(role)) : '');

/** The role's group name ("Anarchist:in"), else the role ("Player"). */
export const groupName = (t, role) => t.groups?.[role] ?? roleText(t, role);

/** The role's group name, else the plural role word ("players"), for a text about the whole group. */
export const groupPlural = (t, role) => {
  const word = groupWords.find(([item]) => item === role);
  return t.groups?.[role] ?? (word ? t(word[2]) : '');
};

/** "Anarchist:in 2": the group name (else the role) and the member's number. */
export const memberLabel = (t, role, number) =>
  Number.isSafeInteger(number) && number > 0
    ? `${groupName(t, role)} ${number}`
    : groupName(t, role);

/** "Mattia (Anarchist:in 1)", or the name alone when the role is unknown. */
export const nameWithGroup = (t, name, role, number) =>
  roleKeys.has(role) ? t('gameNameWithRole', { name, role: memberLabel(t, role, number) }) : name;

export const speedhuntLabel = (t, { pingCount, pingLimit }) => {
  if (!Number.isSafeInteger(pingCount) || pingCount <= 0) return t('gameSpeedhuntActive');
  return t(
    Number.isSafeInteger(pingLimit) && pingLimit > 0
      ? 'gameSpeedhuntActiveWithLimit'
      : 'gameSpeedhuntActiveWithCount',
    { count: pingCount, limit: pingLimit },
  );
};

const liveShareSources = new Map([
  ['manual', 'gameLiveShareManual'],
  ['geofence', 'gameLiveShareGeofence'],
  ['speedhunt', 'gameLiveShareSpeedhunt'],
]);

export const liveShareReason = (t, { reason, source }) => {
  const customReason = typeof reason === 'string' ? reason.trim() : '';
  const sourceReason = t(liveShareSources.get(source) ?? 'gameLiveShareNoReason');
  if (source === 'geofence' && customReason) return `${sourceReason} · ${customReason}`;
  return customReason || sourceReason;
};

export const requestStateColors = {
  pending: 'default',
  awaitingApproval: 'warning',
  approved: 'info',
  executing: 'info',
  succeeded: 'success',
  failed: 'error',
  rejected: 'error',
  expired: 'default',
  cancelled: 'default',
};

export const pingStateColors = {
  scheduled: 'info',
  due: 'warning',
  stopped: 'default',
  notRunning: 'default',
  offline: 'default',
  sent: 'success',
  skipped: 'default',
  failed: 'error',
  protected: 'success',
  out: 'default',
};

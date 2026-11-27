/**
 * Canonical chrome.storage.local keys owned by CareerDot.
 * Only keys listed here are touched or removed during reset operations.
 */
export const STORAGE_KEYS = {
  META: 'careerd_meta',
  SETTINGS: 'careerd_settings',
  PROFILE: 'careerd_profile',
  RADAR: 'careerd_radar',
  SCHEDULER: 'careerd_scheduler',
  TRACKER: 'careerd_tracker',
} as const;

export const PRE_MIGRATION_BACKUP_KEY = 'careerd_migration_backup' as const;

export const CAREERDOT_STORAGE_KEYS = [
  STORAGE_KEYS.META,
  STORAGE_KEYS.SETTINGS,
  STORAGE_KEYS.PROFILE,
  STORAGE_KEYS.RADAR,
  STORAGE_KEYS.SCHEDULER,
  STORAGE_KEYS.TRACKER,
] as const;

export const ALL_CAREERDOT_MANAGED_KEYS = [
  ...CAREERDOT_STORAGE_KEYS,
  PRE_MIGRATION_BACKUP_KEY,
] as const;

export type CareerDotStorageKey = (typeof CAREERDOT_STORAGE_KEYS)[number];

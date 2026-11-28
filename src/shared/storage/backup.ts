import { CareerDotStorageError } from './errors';
import { STORAGE_KEYS } from './keys';
import { SCHEMA_MIGRATIONS } from './migrations';
import {
  BACKUP_FORMAT_ID,
  CURRENT_SCHEMA_VERSION,
  CareerDotBackupV1Schema,
  MAX_IMPORT_FILE_BYTES,
  type CareerDotBackupV1,
  type WorkspaceData,
} from './schemas';
import type { ThemePreference } from '@/src/shared/theme/theme';

export interface BackupImportPreview {
  exportedAt: string;
  schemaVersion: number;
  theme: ThemePreference;
  hasProfileDraft: boolean;
  profileSnapshots: number;
  savedSearches: number;
  jobs: number;
  scheduledTasks: number;
  executionLogs: number;
  applications: number;
}

export interface ParsedBackupResult {
  backup: CareerDotBackupV1;
  preview: BackupImportPreview;
}

/**
 * Builds a validated CareerDot JSON backup bundle from current workspace data.
 */
export function buildBackupBundle(data: WorkspaceData, now: Date = new Date()): CareerDotBackupV1 {
  const candidate: CareerDotBackupV1 = {
    format: BACKUP_FORMAT_ID,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    data,
  };
  return CareerDotBackupV1Schema.parse(candidate);
}

/**
 * Parses, size-checks, and Zod-validates an imported JSON backup string.
 * Returns both the validated bundle and a summary preview for user confirmation.
 */
export function parseAndPreviewBackup(rawJson: string): ParsedBackupResult {
  const byteLength = new TextEncoder().encode(rawJson).byteLength;
  if (byteLength > MAX_IMPORT_FILE_BYTES) {
    throw new CareerDotStorageError(
      'IMPORT_FAILED',
      `Backup file exceeds the ${String(Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024)))} MB size limit.`,
    );
  }

  let decoded: unknown;
  try {
    decoded = JSON.parse(rawJson);
  } catch (err) {
    throw new CareerDotStorageError('IMPORT_FAILED', 'Selected file is not valid JSON.', err);
  }

  if (typeof decoded !== 'object' || decoded === null || Array.isArray(decoded)) {
    throw new CareerDotStorageError('IMPORT_FAILED', 'Backup root must be a JSON object.');
  }

  const record = decoded as Record<string, unknown>;
  if (record['format'] !== BACKUP_FORMAT_ID) {
    throw new CareerDotStorageError(
      'IMPORT_FAILED',
      'Unrecognized backup format. Expected a CareerDot backup file.',
    );
  }

  if (
    typeof record['schemaVersion'] === 'number' &&
    record['schemaVersion'] > CURRENT_SCHEMA_VERSION
  ) {
    throw new CareerDotStorageError(
      'UNSUPPORTED_VERSION',
      `Backup schema version (v${String(record['schemaVersion'])}) is newer than this extension supports (v${String(CURRENT_SCHEMA_VERSION)}).`,
    );
  }

  let candidate: unknown = decoded;
  const rawVersion = record['schemaVersion'];
  if (
    typeof rawVersion === 'number' &&
    rawVersion >= 1 &&
    rawVersion < CURRENT_SCHEMA_VERSION &&
    typeof record['data'] === 'object' &&
    record['data'] !== null &&
    !Array.isArray(record['data'])
  ) {
    const rawData = record['data'] as Record<string, unknown>;
    let state: Record<string, unknown> = {
      [STORAGE_KEYS.SETTINGS]: rawData['settings'],
      [STORAGE_KEYS.PROFILE]: rawData['profile'],
      [STORAGE_KEYS.RADAR]: rawData['radar'],
      [STORAGE_KEYS.SCHEDULER]: rawData['scheduler'],
      [STORAGE_KEYS.TRACKER]: rawData['tracker'],
    };
    const now = new Date();
    for (let v = rawVersion; v < CURRENT_SCHEMA_VERSION; v += 1) {
      const step = SCHEMA_MIGRATIONS[v];
      if (step) {
        state = step(state, now);
      }
    }
    candidate = {
      ...record,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        settings: state[STORAGE_KEYS.SETTINGS],
        profile: state[STORAGE_KEYS.PROFILE],
        radar: state[STORAGE_KEYS.RADAR],
        scheduler: state[STORAGE_KEYS.SCHEDULER],
        tracker: state[STORAGE_KEYS.TRACKER],
      },
    };
  }

  const parsed = CareerDotBackupV1Schema.safeParse(candidate);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const detail = firstIssue
      ? `${firstIssue.path.join('.') || 'root'}: ${firstIssue.message}`
      : 'Schema validation failed.';
    throw new CareerDotStorageError(
      'IMPORT_FAILED',
      `Backup validation failed (${detail}). Existing data was not modified.`,
      parsed.error,
    );
  }

  const { data, exportedAt, schemaVersion } = parsed.data;
  return {
    backup: parsed.data,
    preview: {
      exportedAt,
      schemaVersion,
      theme: data.settings.theme,
      hasProfileDraft: data.profile.drafts.length > 0,
      profileSnapshots: data.profile.snapshots.length,
      savedSearches: data.radar.savedSearches.length,
      jobs: data.radar.jobs.length,
      scheduledTasks: data.scheduler.tasks.length,
      executionLogs: data.scheduler.logs.length,
      applications: data.tracker.applications.length,
    },
  };
}

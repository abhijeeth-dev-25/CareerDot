import type { StorageAdapter } from './adapter';
import { CareerDotStorageError } from './errors';
import { CAREERDOT_STORAGE_KEYS, STORAGE_KEYS } from './keys';
import {
  MAX_EXECUTION_LOGS,
  MAX_MAINTENANCE_SESSIONS,
  MAX_PROFILE_SNAPSHOTS,
  MAX_SEARCH_REVIEWS,
  ProfileCollectionSchema,
  RadarCollectionSchema,
  STORAGE_QUOTA_BYTES,
  SchedulerCollectionSchema,
  SchemaMetaSchema,
  TrackerCollectionSchema,
  UserSettingsSchema,
  type ExecutionLog,
  type MaintenanceSession,
  type ProfileSnapshot,
  type SchemaMeta,
  type SearchReviewSession,
  type UserSettings,
  type WorkspaceData,
} from './schemas';

export interface StorageUsageInfo {
  bytesInUse: number;
  quotaBytes: number;
  percentUsed: number;
}

/**
 * Retains at most `maxEntries` execution logs using FIFO eviction (oldest removed first).
 * Assumes logs are appended chronologically; keeps the newest `maxEntries` items.
 */
export function applyExecutionLogRetention(
  logs: readonly ExecutionLog[],
  maxEntries: number = MAX_EXECUTION_LOGS,
): ExecutionLog[] {
  if (logs.length <= maxEntries) {
    return [...logs];
  }
  return logs.slice(logs.length - maxEntries);
}

/**
 * Retains at most `maxEntries` profile snapshots using FIFO eviction (oldest removed first).
 * Never touches user-authored ProfileDraft.
 */
export function applyProfileSnapshotRetention(
  snapshots: readonly ProfileSnapshot[],
  maxEntries: number = MAX_PROFILE_SNAPSHOTS,
): ProfileSnapshot[] {
  if (snapshots.length <= maxEntries) {
    return [...snapshots];
  }
  return snapshots.slice(snapshots.length - maxEntries);
}

const ACTIVE_SESSION_STATUSES = new Set(['review_pending', 'ready_for_review', 'changes_prepared']);

/**
 * Retains at most `maxEntries` maintenance sessions while protecting active/pending sessions
 * from silent eviction. Evicts oldest terminal sessions first.
 */
export function applyMaintenanceSessionRetention(
  sessions: readonly MaintenanceSession[],
  maxEntries: number = MAX_MAINTENANCE_SESSIONS,
): MaintenanceSession[] {
  if (sessions.length <= maxEntries) {
    return [...sessions];
  }

  let excess = sessions.length - maxEntries;
  const kept: MaintenanceSession[] = [];
  for (const session of sessions) {
    if (excess > 0 && !ACTIVE_SESSION_STATUSES.has(session.status)) {
      excess -= 1;
      continue;
    }
    kept.push(session);
  }

  if (kept.length <= maxEntries) {
    return kept;
  }
  return kept.slice(kept.length - maxEntries);
}

/**
 * Retains at most `maxEntries` search review sessions while preserving pending_review sessions.
 */
export function applySearchReviewRetention(
  reviews: readonly SearchReviewSession[],
  maxEntries: number = MAX_SEARCH_REVIEWS,
): SearchReviewSession[] {
  if (reviews.length <= maxEntries) {
    return [...reviews];
  }
  let excess = reviews.length - maxEntries;
  const kept: SearchReviewSession[] = [];
  for (const review of reviews) {
    if (excess > 0 && review.status !== 'pending_review') {
      excess -= 1;
      continue;
    }
    kept.push(review);
  }
  if (kept.length <= maxEntries) {
    return kept;
  }
  return kept.slice(kept.length - maxEntries);
}

export async function readValidatedMeta(adapter: StorageAdapter): Promise<SchemaMeta> {
  const raw = await adapter.get(STORAGE_KEYS.META);
  const parsed = SchemaMetaSchema.safeParse(raw[STORAGE_KEYS.META]);
  if (!parsed.success) {
    throw new CareerDotStorageError(
      'CORRUPTED_DATA',
      'Storage metadata is missing or invalid.',
      parsed.error,
    );
  }
  return parsed.data;
}

export async function readValidatedSettings(adapter: StorageAdapter): Promise<UserSettings> {
  const raw = await adapter.get(STORAGE_KEYS.SETTINGS);
  const parsed = UserSettingsSchema.safeParse(raw[STORAGE_KEYS.SETTINGS]);
  if (!parsed.success) {
    throw new CareerDotStorageError(
      'CORRUPTED_DATA',
      'User settings in local storage are missing or invalid.',
      parsed.error,
    );
  }
  return parsed.data;
}

export async function readValidatedWorkspace(adapter: StorageAdapter): Promise<WorkspaceData> {
  const raw = await adapter.get([...CAREERDOT_STORAGE_KEYS]);

  const settings = UserSettingsSchema.safeParse(raw[STORAGE_KEYS.SETTINGS]);
  const profile = ProfileCollectionSchema.safeParse(raw[STORAGE_KEYS.PROFILE]);
  const radar = RadarCollectionSchema.safeParse(raw[STORAGE_KEYS.RADAR]);
  const scheduler = SchedulerCollectionSchema.safeParse(raw[STORAGE_KEYS.SCHEDULER]);
  const tracker = TrackerCollectionSchema.safeParse(raw[STORAGE_KEYS.TRACKER]);

  if (
    !settings.success ||
    !profile.success ||
    !radar.success ||
    !scheduler.success ||
    !tracker.success
  ) {
    throw new CareerDotStorageError(
      'CORRUPTED_DATA',
      'One or more workspace collections failed validation.',
    );
  }

  return {
    settings: settings.data,
    profile: profile.data,
    radar: radar.data,
    scheduler: scheduler.data,
    tracker: tracker.data,
  };
}

export async function getStorageUsageInfo(adapter: StorageAdapter): Promise<StorageUsageInfo> {
  const bytesInUse = await adapter.getBytesInUse([...CAREERDOT_STORAGE_KEYS]);
  const percentUsed = Math.min(100, Math.round((bytesInUse / STORAGE_QUOTA_BYTES) * 1000) / 10);
  return {
    bytesInUse,
    quotaBytes: STORAGE_QUOTA_BYTES,
    percentUsed,
  };
}

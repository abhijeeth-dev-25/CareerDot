import { compareProfileDraftWithSnapshot } from '@/src/features/profile/diff';
import { ThemePreferenceSchema, type ThemePreference } from '@/src/shared/theme/theme';
import { configureStorageAccessLevel, type StorageAdapter } from './adapter';
import { buildBackupBundle, parseAndPreviewBackup, type BackupImportPreview } from './backup';
import { CareerDotStorageError } from './errors';
import { PRE_MIGRATION_BACKUP_KEY, STORAGE_KEYS } from './keys';
import { initializeOrMigrateStorage, type InitializeStorageResult } from './migrations';
import {
  applyExecutionLogRetention,
  applyMaintenanceSessionRetention,
  applyProfileSnapshotRetention,
  getStorageUsageInfo,
  readValidatedMeta,
  readValidatedSettings,
  readValidatedWorkspace,
  type StorageUsageInfo,
} from './repositories';
import {
  CURRENT_SCHEMA_VERSION,
  ExecutionLogSchema,
  MAX_COMPLETED_EXECUTION_KEYS,
  MAX_PROFILE_DRAFTS,
  MAX_VISIBILITY_OBSERVATIONS,
  MaintenanceSessionSchema,
  ProfileCollectionSchema,
  ProfileDraftSchema,
  ProfileFieldKeySchema,
  ProfileSnapshotSchema,
  ScheduledTaskSchema,
  SchedulerCollectionSchema,
  UserSettingsSchema,
  VisibilityObservationSchema,
  createDefaultMeta,
  createDefaultWorkspaceData,
  type CareerDotBackupV1,
  type ExecutionLog,
  type ExecutionStatus,
  type MaintenanceSession,
  type MaintenanceSessionStatus,
  type PreparedProfileDraft,
  type ProfileCollection,
  type ProfileDraft,
  type ProfileFieldKey,
  type ProfileSnapshot,
  type ProfileSnapshotSource,
  type ScheduledTask,
  type ScheduledTaskKind,
  type SchedulerCollection,
  type TriggerSource,
  type UserSettings,
  type VisibilityObservation,
} from './schemas';

export interface ProfileDraftInput {
  name: string;
  headline: string;
  summary: string;
  skills: string[];
  projectHighlights: string[];
  targetRoles: string[];
  preferredLocations: string[];
  experienceYears: number;
  resumeReference?: string | undefined;
}

export interface UpdateProfileDraftInput extends ProfileDraftInput {
  id: string;
}

export interface VisibilityObservationInput {
  observedDate: string;
  periodLabel: string;
  searchAppearances?: number | undefined;
  profileViews?: number | undefined;
  recruiterContacts?: number | undefined;
  note?: string | undefined;
}

export interface CreateScheduleInput {
  name: string;
  kind: ScheduledTaskKind;
  timeOfDay: string;
  weekdays: number[];
  enabled: boolean;
  notificationsEnabled: boolean;
}

export interface UpdateScheduleInput extends CreateScheduleInput {
  id: string;
}

export interface MaintenanceExecutionClaim {
  taskId: string;
  workspaceEpoch: string;
  scheduleRevision: number;
}

export interface StartMaintenanceSessionResult {
  session: MaintenanceSession | null;
  profile: ProfileCollection;
  created: boolean;
  skippedReason?: 'stale_claim' | 'duplicate_execution' | 'consolidated_pending' | undefined;
}

const ACTIVE_MAINTENANCE_STATUSES = new Set<MaintenanceSessionStatus>([
  'review_pending',
  'ready_for_review',
  'changes_prepared',
]);

const ALLOWED_SESSION_TRANSITIONS: Record<
  MaintenanceSessionStatus,
  readonly MaintenanceSessionStatus[]
> = {
  review_pending: [
    'ready_for_review',
    'changes_prepared',
    'confirmed_complete',
    'no_changes_required',
    'cancelled',
    'failed',
  ],
  ready_for_review: [
    'changes_prepared',
    'confirmed_complete',
    'no_changes_required',
    'cancelled',
    'failed',
  ],
  changes_prepared: [
    'changes_prepared',
    'confirmed_complete',
    'no_changes_required',
    'cancelled',
    'failed',
  ],
  confirmed_complete: [],
  no_changes_required: [],
  cancelled: [],
  failed: [],
};

function toPreparedDraft(draft: ProfileDraft): PreparedProfileDraft {
  return {
    headline: draft.headline,
    summary: draft.summary,
    skills: [...draft.skills],
    projectHighlights: [...draft.projectHighlights],
    targetRoles: [...draft.targetRoles],
    preferredLocations: [...draft.preferredLocations],
    experienceYears: draft.experienceYears,
    ...(draft.resumeReference ? { resumeReference: draft.resumeReference } : {}),
  };
}

export interface ClaimExecutionResult {
  claimed: true;
  logId: string;
  task: ScheduledTask;
  workspaceEpoch: string;
  scheduleRevision: number;
  globalNotificationsEnabled: boolean;
}

export interface SkipExecutionResult {
  claimed: false;
  reason: 'not_found' | 'disabled' | 'duplicate' | 'already_running' | 'stale_occurrence';
}

export interface ApplyRecoveryOptions {
  /** Treat any 'running' log as stale/uncertain (use on fresh SW startup). */
  treatRunningAsStale?: boolean;
  /** Age in ms after which a 'running' log is considered stale during in-process recovery. */
  staleThresholdMs?: number;
}

export interface RecoveryPlan {
  tasks: ScheduledTask[];
  recoveredStaleCount: number;
  markedMissedCount: number;
  dueRecoveryRuns: Array<{ task: ScheduledTask; scheduledFor: Date; executionKey: string }>;
}

/**
 * Serializes all CareerDot read-modify-write mutations through a single promise queue
 * so concurrent requests from Popup and Dashboard never lose updates.
 * Zero critical state is retained in memory across operations.
 */
export class StorageController {
  private readonly adapter: StorageAdapter;
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor(adapter: StorageAdapter) {
    this.adapter = adapter;
  }

  private enqueueWrite<T>(operation: () => Promise<T>): Promise<T> {
    const next = this.writeQueue.then(operation, operation);
    this.writeQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async initialize(
    legacyTheme?: ThemePreference,
    now: Date = new Date(),
    checkLegacyTheme?: boolean,
  ): Promise<InitializeStorageResult> {
    return this.enqueueWrite(async () => {
      await configureStorageAccessLevel(this.adapter);
      return initializeOrMigrateStorage(this.adapter, {
        legacyTheme,
        checkLegacyTheme,
        now,
      });
    });
  }

  async getSettings(): Promise<UserSettings> {
    return this.enqueueWrite(async () => {
      await configureStorageAccessLevel(this.adapter);
      await initializeOrMigrateStorage(this.adapter);
      return readValidatedSettings(this.adapter);
    });
  }

  async setTheme(theme: ThemePreference, now: Date = new Date()): Promise<UserSettings> {
    const parsedTheme = ThemePreferenceSchema.safeParse(theme);
    if (!parsedTheme.success) {
      throw new CareerDotStorageError('VALIDATION_FAILED', 'Invalid theme preference.');
    }

    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const current = await readValidatedSettings(this.adapter);
      const currentMeta = await readValidatedMeta(this.adapter);
      const next: UserSettings = UserSettingsSchema.parse({
        ...current,
        theme: parsedTheme.data,
        updatedAt: now.toISOString(),
      });
      await this.adapter.set({
        [STORAGE_KEYS.META]: { ...currentMeta, legacyThemeChecked: true },
        [STORAGE_KEYS.SETTINGS]: next,
      });
      return next;
    });
  }

  async getUsage(): Promise<StorageUsageInfo> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter);
      return getStorageUsageInfo(this.adapter);
    });
  }

  async exportBackup(now: Date = new Date()): Promise<CareerDotBackupV1> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const workspace = await readValidatedWorkspace(this.adapter);
      return buildBackupBundle(workspace, now);
    });
  }

  async importBackup(
    rawJson: string,
    now: Date = new Date(),
  ): Promise<{ settings: UserSettings; preview: BackupImportPreview }> {
    const { backup, preview } = parseAndPreviewBackup(rawJson);

    return this.enqueueWrite(async () => {
      const existingRaw = await this.adapter.get(STORAGE_KEYS.META);
      const existingMeta = existingRaw[STORAGE_KEYS.META]
        ? await readValidatedMeta(this.adapter).catch(() => createDefaultMeta(now, true))
        : createDefaultMeta(now, true);

      const nextMeta = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        installedAt: existingMeta.installedAt,
        lastMigratedAt: now.toISOString(),
        legacyThemeChecked: true,
        workspaceEpoch: crypto.randomUUID(),
      };

      // Restored automation safety: disable Naukri integration and all scheduled tasks
      // until the user explicitly reviews and re-enables them, and cancel pending maintenance sessions.
      const { data } = backup;
      const safeSettings: UserSettings = {
        ...data.settings,
        naukriIntegrationEnabled: false,
      };
      const safeProfile: ProfileCollection = {
        ...data.profile,
        sessions: data.profile.sessions.map((s) =>
          ACTIVE_MAINTENANCE_STATUSES.has(s.status)
            ? {
                ...s,
                status: 'cancelled' as const,
                updatedAt: now.toISOString(),
                completedAt: now.toISOString(),
              }
            : s,
        ),
      };
      const safeScheduler = {
        ...data.scheduler,
        tasks: data.scheduler.tasks.map((task) => {
          const rest = { ...task };
          delete rest.alarmSyncError;
          return {
            ...rest,
            enabled: false,
            scheduleRevision: (task.scheduleRevision ?? 1) + 1,
          };
        }),
      };

      await this.adapter.set({
        [STORAGE_KEYS.META]: nextMeta,
        [STORAGE_KEYS.SETTINGS]: safeSettings,
        [STORAGE_KEYS.PROFILE]: safeProfile,
        [STORAGE_KEYS.RADAR]: data.radar,
        [STORAGE_KEYS.SCHEDULER]: safeScheduler,
        [STORAGE_KEYS.TRACKER]: data.tracker,
      });
      await this.adapter.remove(PRE_MIGRATION_BACKUP_KEY);

      return { settings: safeSettings, preview };
    });
  }

  async resetWorkspace(now: Date = new Date()): Promise<UserSettings> {
    return this.enqueueWrite(async () => {
      const meta = createDefaultMeta(now, true);
      const defaults = createDefaultWorkspaceData(now, 'system');

      await this.adapter.set({
        [STORAGE_KEYS.META]: meta,
        [STORAGE_KEYS.SETTINGS]: defaults.settings,
        [STORAGE_KEYS.PROFILE]: defaults.profile,
        [STORAGE_KEYS.RADAR]: defaults.radar,
        [STORAGE_KEYS.SCHEDULER]: defaults.scheduler,
        [STORAGE_KEYS.TRACKER]: defaults.tracker,
      });
      await this.adapter.remove(PRE_MIGRATION_BACKUP_KEY);

      return defaults.settings;
    });
  }

  /**
   * Appends a validated ProfileSnapshot while enforcing the 50-snapshot FIFO retention cap.
   */
  async addProfileSnapshot(snapshot: ProfileSnapshot, now: Date = new Date()): Promise<void> {
    const validSnapshot = ProfileSnapshotSchema.parse(snapshot);
    await this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.PROFILE);
      const collection = ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);
      const nextSnapshots = applyProfileSnapshotRetention([...collection.snapshots, validSnapshot]);
      await this.adapter.set({
        [STORAGE_KEYS.PROFILE]: {
          ...collection,
          snapshots: nextSnapshots,
        },
      });
    });
  }

  async getProfileState(now: Date = new Date()): Promise<ProfileCollection> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.PROFILE);
      return ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);
    });
  }

  async createProfileDraft(
    input: ProfileDraftInput,
    now: Date = new Date(),
  ): Promise<{ draft: ProfileDraft; profile: ProfileCollection }> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.PROFILE);
      const collection = ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);
      if (collection.drafts.length >= MAX_PROFILE_DRAFTS) {
        throw new CareerDotStorageError(
          'VALIDATION_FAILED',
          `Maximum of ${String(MAX_PROFILE_DRAFTS)} profile drafts reached. Delete an unused draft before creating another.`,
        );
      }
      const iso = now.toISOString();
      const draft = ProfileDraftSchema.parse({
        ...input,
        id: crypto.randomUUID(),
        createdAt: iso,
        updatedAt: iso,
      });
      const nextCollection = ProfileCollectionSchema.parse({
        ...collection,
        drafts: [...collection.drafts, draft],
        activeDraftId: collection.activeDraftId ?? draft.id,
      });
      await this.adapter.set({ [STORAGE_KEYS.PROFILE]: nextCollection });
      return { draft, profile: nextCollection };
    });
  }

  async updateProfileDraft(
    input: UpdateProfileDraftInput,
    now: Date = new Date(),
  ): Promise<{ draft: ProfileDraft; profile: ProfileCollection }> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.PROFILE);
      const collection = ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);
      const existing = collection.drafts.find((d) => d.id === input.id);
      if (!existing) {
        throw new CareerDotStorageError('VALIDATION_FAILED', 'Profile draft not found.');
      }
      const updated = ProfileDraftSchema.parse({
        ...existing,
        ...input,
        createdAt: existing.createdAt,
        updatedAt: now.toISOString(),
      });
      const nextCollection = ProfileCollectionSchema.parse({
        ...collection,
        drafts: collection.drafts.map((d) => (d.id === input.id ? updated : d)),
      });
      await this.adapter.set({ [STORAGE_KEYS.PROFILE]: nextCollection });
      return { draft: updated, profile: nextCollection };
    });
  }

  async duplicateProfileDraft(
    draftId: string,
    now: Date = new Date(),
  ): Promise<{ draft: ProfileDraft; profile: ProfileCollection }> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.PROFILE);
      const collection = ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);
      if (collection.drafts.length >= MAX_PROFILE_DRAFTS) {
        throw new CareerDotStorageError(
          'VALIDATION_FAILED',
          `Maximum of ${String(MAX_PROFILE_DRAFTS)} profile drafts reached. Delete an unused draft before duplicating.`,
        );
      }
      const source = collection.drafts.find((d) => d.id === draftId);
      if (!source) {
        throw new CareerDotStorageError('VALIDATION_FAILED', 'Profile draft not found.');
      }
      const iso = now.toISOString();
      const copyName = `${source.name} (Copy)`.slice(0, 80);
      const duplicate = ProfileDraftSchema.parse({
        ...source,
        id: crypto.randomUUID(),
        name: copyName,
        createdAt: iso,
        updatedAt: iso,
      });
      const nextCollection = ProfileCollectionSchema.parse({
        ...collection,
        drafts: [...collection.drafts, duplicate],
        activeDraftId: duplicate.id,
      });
      await this.adapter.set({ [STORAGE_KEYS.PROFILE]: nextCollection });
      return { draft: duplicate, profile: nextCollection };
    });
  }

  async deleteProfileDraft(draftId: string, now: Date = new Date()): Promise<ProfileCollection> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.PROFILE);
      const collection = ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);
      const remaining = collection.drafts.filter((d) => d.id !== draftId);
      const nextActiveId =
        collection.activeDraftId === draftId
          ? (remaining[0]?.id ?? null)
          : collection.activeDraftId;
      const nextCollection = ProfileCollectionSchema.parse({
        ...collection,
        drafts: remaining,
        activeDraftId: nextActiveId,
      });
      await this.adapter.set({ [STORAGE_KEYS.PROFILE]: nextCollection });
      return nextCollection;
    });
  }

  async selectActiveProfileDraft(
    draftId: string,
    now: Date = new Date(),
  ): Promise<ProfileCollection> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.PROFILE);
      const collection = ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);
      if (!collection.drafts.some((d) => d.id === draftId)) {
        throw new CareerDotStorageError('VALIDATION_FAILED', 'Profile draft not found.');
      }
      const nextCollection = ProfileCollectionSchema.parse({
        ...collection,
        activeDraftId: draftId,
      });
      await this.adapter.set({ [STORAGE_KEYS.PROFILE]: nextCollection });
      return nextCollection;
    });
  }

  async createProfileSnapshot(
    draftId: string,
    source: ProfileSnapshotSource = 'manual',
    note?: string,
    now: Date = new Date(),
  ): Promise<{ snapshot: ProfileSnapshot; profile: ProfileCollection }> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.PROFILE);
      const collection = ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);
      const draft = collection.drafts.find((d) => d.id === draftId);
      if (!draft) {
        throw new CareerDotStorageError('VALIDATION_FAILED', 'Profile draft not found.');
      }
      const previous = collection.snapshots.at(-1) ?? null;
      const diffs = compareProfileDraftWithSnapshot(draft, previous);
      const changedFields = diffs.filter((d) => d.kind !== 'unchanged').map((d) => d.field);

      const snapshot = ProfileSnapshotSchema.parse({
        id: crypto.randomUUID(),
        draftId: draft.id,
        draftName: draft.name,
        headline: draft.headline,
        summary: draft.summary,
        skills: draft.skills,
        projectHighlights: draft.projectHighlights,
        targetRoles: draft.targetRoles,
        preferredLocations: draft.preferredLocations,
        experienceYears: draft.experienceYears,
        ...(draft.resumeReference ? { resumeReference: draft.resumeReference } : {}),
        source,
        changedFields,
        ...(note?.trim() ? { note: note.trim() } : {}),
        createdAt: now.toISOString(),
      });

      const nextSnapshots = applyProfileSnapshotRetention([...collection.snapshots, snapshot]);
      const nextCollection = ProfileCollectionSchema.parse({
        ...collection,
        snapshots: nextSnapshots,
        ...(source === 'naukri_confirmed'
          ? { lastConfirmedRemoteUpdateAt: now.toISOString() }
          : {}),
      });
      await this.adapter.set({ [STORAGE_KEYS.PROFILE]: nextCollection });
      return { snapshot, profile: nextCollection };
    });
  }

  async restoreSnapshotToDraft(
    snapshotId: string,
    now: Date = new Date(),
  ): Promise<{ draft: ProfileDraft; profile: ProfileCollection }> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.PROFILE);
      const collection = ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);
      if (collection.drafts.length >= MAX_PROFILE_DRAFTS) {
        throw new CareerDotStorageError(
          'VALIDATION_FAILED',
          `Maximum of ${String(MAX_PROFILE_DRAFTS)} profile drafts reached. Delete an unused draft before restoring a snapshot.`,
        );
      }
      const snap = collection.snapshots.find((s) => s.id === snapshotId);
      if (!snap) {
        throw new CareerDotStorageError('VALIDATION_FAILED', 'Profile snapshot not found.');
      }

      const iso = now.toISOString();
      const restoredDraft = ProfileDraftSchema.parse({
        id: crypto.randomUUID(),
        name: `${snap.draftName ?? 'Restored'} (${iso.slice(0, 10)})`.slice(0, 80),
        headline: snap.headline ?? 'Draft restored from partial snapshot',
        summary: snap.summary ?? 'Summary not recorded in partial snapshot.',
        skills: snap.skills ?? [],
        projectHighlights: snap.projectHighlights ?? [],
        targetRoles: snap.targetRoles ?? [],
        preferredLocations: snap.preferredLocations ?? [],
        experienceYears: snap.experienceYears ?? 0,
        ...(snap.resumeReference ? { resumeReference: snap.resumeReference } : {}),
        createdAt: iso,
        updatedAt: iso,
      });

      const nextCollection = ProfileCollectionSchema.parse({
        ...collection,
        drafts: [...collection.drafts, restoredDraft],
        activeDraftId: restoredDraft.id,
      });
      await this.adapter.set({ [STORAGE_KEYS.PROFILE]: nextCollection });
      return { draft: restoredDraft, profile: nextCollection };
    });
  }

  async startMaintenanceSession(
    draftId?: string,
    triggerSource: TriggerSource = 'manual',
    executionKey?: string,
    now: Date = new Date(),
    executionClaim?: MaintenanceExecutionClaim,
  ): Promise<StartMaintenanceSessionResult> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get([
        STORAGE_KEYS.META,
        STORAGE_KEYS.PROFILE,
        STORAGE_KEYS.SCHEDULER,
      ]);
      const collection = ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);

      if (executionClaim) {
        const meta = await readValidatedMeta(this.adapter).catch(() => null);
        if (!meta || (meta.workspaceEpoch ?? '') !== executionClaim.workspaceEpoch) {
          return {
            session: null,
            profile: collection,
            created: false,
            skippedReason: 'stale_claim',
          };
        }
        const schedulerParsed = SchedulerCollectionSchema.safeParse(raw[STORAGE_KEYS.SCHEDULER]);
        if (!schedulerParsed.success) {
          return {
            session: null,
            profile: collection,
            created: false,
            skippedReason: 'stale_claim',
          };
        }
        const task = schedulerParsed.data.tasks.find((t) => t.id === executionClaim.taskId);
        if (!task) {
          return {
            session: null,
            profile: collection,
            created: false,
            skippedReason: 'stale_claim',
          };
        }
        if (
          triggerSource !== 'manual' &&
          (!task.enabled || (task.scheduleRevision ?? 1) !== executionClaim.scheduleRevision)
        ) {
          return {
            session: null,
            profile: collection,
            created: false,
            skippedReason: 'stale_claim',
          };
        }
      }

      if (executionKey) {
        const existing = collection.sessions.find((s) => s.executionKey === executionKey);
        if (existing) {
          return {
            session: existing,
            profile: collection,
            created: false,
            skippedReason: 'duplicate_execution',
          };
        }
      }

      const targetDraft =
        (draftId ? collection.drafts.find((d) => d.id === draftId) : undefined) ??
        (collection.activeDraftId
          ? collection.drafts.find((d) => d.id === collection.activeDraftId)
          : undefined) ??
        collection.drafts[0];

      const iso = now.toISOString();
      const targetDraftId = targetDraft?.id ?? null;

      // Consolidate duplicate pending sessions for the same target draft so repeated
      // scheduled reviews do not accumulate redundant pending entries.
      const existingPendingIdx = collection.sessions.findIndex(
        (s) => ACTIVE_MAINTENANCE_STATUSES.has(s.status) && (s.draftId ?? null) === targetDraftId,
      );
      if (existingPendingIdx !== -1) {
        const existingPending = collection.sessions[existingPendingIdx];
        if (existingPending) {
          const refreshed = MaintenanceSessionSchema.parse({
            ...existingPending,
            updatedAt: iso,
          });
          const nextCollection = ProfileCollectionSchema.parse({
            ...collection,
            sessions: collection.sessions.map((s, idx) =>
              idx === existingPendingIdx ? refreshed : s,
            ),
          });
          await this.adapter.set({ [STORAGE_KEYS.PROFILE]: nextCollection });
          return {
            session: refreshed,
            profile: nextCollection,
            created: false,
            skippedReason: 'consolidated_pending',
          };
        }
      }

      const session = MaintenanceSessionSchema.parse({
        id: crypto.randomUUID(),
        ...(targetDraft
          ? {
              draftId: targetDraft.id,
              draftName: targetDraft.name,
              preparedDraft: toPreparedDraft(targetDraft),
            }
          : {}),
        ...(executionKey ? { executionKey } : {}),
        triggerSource,
        status: triggerSource === 'manual' ? 'ready_for_review' : 'review_pending',
        confirmedFields: [],
        createdAt: iso,
        updatedAt: iso,
      });

      const nextSessions = applyMaintenanceSessionRetention([...collection.sessions, session]);
      const nextCollection = ProfileCollectionSchema.parse({
        ...collection,
        sessions: nextSessions,
      });
      await this.adapter.set({ [STORAGE_KEYS.PROFILE]: nextCollection });
      return { session, profile: nextCollection, created: true };
    });
  }

  async updateMaintenanceSession(
    sessionId: string,
    status: MaintenanceSessionStatus,
    confirmedFields: string[] = [],
    note?: string,
    now: Date = new Date(),
  ): Promise<{ session: MaintenanceSession; profile: ProfileCollection }> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.PROFILE);
      const collection = ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);
      const existing = collection.sessions.find((s) => s.id === sessionId);
      if (!existing) {
        throw new CareerDotStorageError('VALIDATION_FAILED', 'Maintenance session not found.');
      }

      const allowedTargets = ALLOWED_SESSION_TRANSITIONS[existing.status];
      if (!allowedTargets.includes(status)) {
        throw new CareerDotStorageError(
          'VALIDATION_FAILED',
          `Invalid maintenance session transition from "${existing.status}" to "${status}".`,
        );
      }

      const normalizedFields: ProfileFieldKey[] = [];
      const seenFields = new Set<ProfileFieldKey>();
      for (const rawField of confirmedFields) {
        const parsedField = ProfileFieldKeySchema.safeParse(rawField);
        if (!parsedField.success) {
          throw new CareerDotStorageError(
            'VALIDATION_FAILED',
            `Unsupported profile field "${rawField}" in confirmation.`,
          );
        }
        if (!seenFields.has(parsedField.data)) {
          seenFields.add(parsedField.data);
          normalizedFields.push(parsedField.data);
        }
      }

      if (status === 'confirmed_complete' && normalizedFields.length === 0) {
        throw new CareerDotStorageError(
          'VALIDATION_FAILED',
          'Select at least one confirmed field before completing a Naukri update.',
        );
      }

      const iso = now.toISOString();
      const isTerminal = !ACTIVE_MAINTENANCE_STATUSES.has(status);
      const effectiveConfirmedFields = status === 'confirmed_complete' ? normalizedFields : [];

      let nextSnapshots = collection.snapshots;
      let lastConfirmedRemoteUpdateAt = collection.lastConfirmedRemoteUpdateAt;

      if (status === 'confirmed_complete') {
        const liveDraft = existing.draftId
          ? collection.drafts.find((d) => d.id === existing.draftId)
          : undefined;
        const prepared =
          existing.preparedDraft ?? (liveDraft ? toPreparedDraft(liveDraft) : undefined);

        if (!prepared) {
          throw new CareerDotStorageError(
            'VALIDATION_FAILED',
            'Cannot confirm a Naukri update without a prepared profile draft.',
          );
        }

        const prevConfirmed =
          [...collection.snapshots].reverse().find((s) => s.source === 'naukri_confirmed') ?? null;

        const confirmedSet = new Set<ProfileFieldKey>(effectiveConfirmedFields);

        const headlineVal = confirmedSet.has('headline')
          ? prepared.headline
          : prevConfirmed?.headline;
        const summaryVal = confirmedSet.has('summary') ? prepared.summary : prevConfirmed?.summary;
        const skillsVal = confirmedSet.has('skills') ? prepared.skills : prevConfirmed?.skills;
        const projectsVal = confirmedSet.has('projectHighlights')
          ? prepared.projectHighlights
          : prevConfirmed?.projectHighlights;
        const rolesVal = confirmedSet.has('targetRoles')
          ? prepared.targetRoles
          : prevConfirmed?.targetRoles;
        const locationsVal = confirmedSet.has('preferredLocations')
          ? prepared.preferredLocations
          : prevConfirmed?.preferredLocations;
        const expVal = confirmedSet.has('experienceYears')
          ? prepared.experienceYears
          : prevConfirmed?.experienceYears;
        const resumeRef = confirmedSet.has('resumeReference')
          ? prepared.resumeReference
          : prevConfirmed?.resumeReference;

        const snap = ProfileSnapshotSchema.parse({
          id: crypto.randomUUID(),
          ...(existing.draftId ? { draftId: existing.draftId } : {}),
          ...(existing.draftName
            ? { draftName: existing.draftName }
            : liveDraft
              ? { draftName: liveDraft.name }
              : {}),
          ...(headlineVal !== undefined ? { headline: headlineVal } : {}),
          ...(summaryVal !== undefined ? { summary: summaryVal } : {}),
          ...(skillsVal !== undefined ? { skills: skillsVal } : {}),
          ...(projectsVal !== undefined ? { projectHighlights: projectsVal } : {}),
          ...(rolesVal !== undefined ? { targetRoles: rolesVal } : {}),
          ...(locationsVal !== undefined ? { preferredLocations: locationsVal } : {}),
          ...(expVal !== undefined ? { experienceYears: expVal } : {}),
          ...(resumeRef !== undefined ? { resumeReference: resumeRef } : {}),
          source: 'naukri_confirmed',
          changedFields: effectiveConfirmedFields,
          ...(note?.trim() ? { note: note.trim() } : {}),
          createdAt: iso,
        });

        lastConfirmedRemoteUpdateAt = iso;
        nextSnapshots = applyProfileSnapshotRetention([...collection.snapshots, snap]);
      }

      const updatedSession = MaintenanceSessionSchema.parse({
        ...existing,
        status,
        confirmedFields: effectiveConfirmedFields,
        ...(note?.trim() ? { note: note.trim() } : {}),
        updatedAt: iso,
        ...(isTerminal ? { completedAt: iso } : {}),
      });

      const nextCollection = ProfileCollectionSchema.parse({
        ...collection,
        snapshots: nextSnapshots,
        sessions: collection.sessions.map((s) => (s.id === sessionId ? updatedSession : s)),
        ...(lastConfirmedRemoteUpdateAt ? { lastConfirmedRemoteUpdateAt } : {}),
      });
      await this.adapter.set({ [STORAGE_KEYS.PROFILE]: nextCollection });
      return { session: updatedSession, profile: nextCollection };
    });
  }

  async addVisibilityObservation(
    input: VisibilityObservationInput,
    now: Date = new Date(),
  ): Promise<{ observation: VisibilityObservation; profile: ProfileCollection }> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.PROFILE);
      const collection = ProfileCollectionSchema.parse(raw[STORAGE_KEYS.PROFILE]);
      const observation = VisibilityObservationSchema.parse({
        id: crypto.randomUUID(),
        observedDate: input.observedDate,
        periodLabel: input.periodLabel,
        ...(input.searchAppearances !== undefined
          ? { searchAppearances: input.searchAppearances }
          : {}),
        ...(input.profileViews !== undefined ? { profileViews: input.profileViews } : {}),
        ...(input.recruiterContacts !== undefined
          ? { recruiterContacts: input.recruiterContacts }
          : {}),
        ...(input.note?.trim() ? { note: input.note.trim() } : {}),
        createdAt: now.toISOString(),
      });
      const nextObservations = [...collection.observations, observation].slice(
        -MAX_VISIBILITY_OBSERVATIONS,
      );
      const nextCollection = ProfileCollectionSchema.parse({
        ...collection,
        observations: nextObservations,
      });
      await this.adapter.set({ [STORAGE_KEYS.PROFILE]: nextCollection });
      return { observation, profile: nextCollection };
    });
  }

  /**
   * Appends a validated ExecutionLog while enforcing the 200-log FIFO retention cap.
   */
  async appendExecutionLog(log: ExecutionLog, now: Date = new Date()): Promise<void> {
    const validLog = ExecutionLogSchema.parse(log);
    await this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.SCHEDULER);
      const collection = SchedulerCollectionSchema.parse(raw[STORAGE_KEYS.SCHEDULER]);
      const nextLogs = applyExecutionLogRetention([...collection.logs, validLog]);
      await this.adapter.set({
        [STORAGE_KEYS.SCHEDULER]: {
          ...collection,
          logs: nextLogs,
        },
      });
    });
  }

  async getSchedulerState(now: Date = new Date()): Promise<{
    scheduler: SchedulerCollection;
    settings: UserSettings;
  }> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get([STORAGE_KEYS.SCHEDULER, STORAGE_KEYS.SETTINGS]);
      return {
        scheduler: SchedulerCollectionSchema.parse(raw[STORAGE_KEYS.SCHEDULER]),
        settings: UserSettingsSchema.parse(raw[STORAGE_KEYS.SETTINGS]),
      };
    });
  }

  async createScheduledTask(
    input: CreateScheduleInput,
    now: Date = new Date(),
  ): Promise<{ task: ScheduledTask; tasks: ScheduledTask[] }> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.SCHEDULER);
      const collection = SchedulerCollectionSchema.parse(raw[STORAGE_KEYS.SCHEDULER]);
      const iso = now.toISOString();
      const task = ScheduledTaskSchema.parse({
        id: crypto.randomUUID(),
        name: input.name,
        kind: input.kind,
        enabled: input.enabled,
        notificationsEnabled: input.notificationsEnabled,
        weekdays: [...input.weekdays].sort((a, b) => a - b),
        timeOfDay: input.timeOfDay,
        missedRunPolicy: 'notify_within_grace',
        scheduleRevision: 1,
        eligibleAfter: iso,
        createdAt: iso,
        updatedAt: iso,
      });
      const nextTasks = [...collection.tasks, task];
      await this.adapter.set({
        [STORAGE_KEYS.SCHEDULER]: { ...collection, tasks: nextTasks },
      });
      return { task, tasks: nextTasks };
    });
  }

  async updateScheduledTask(
    input: UpdateScheduleInput,
    now: Date = new Date(),
  ): Promise<{ task: ScheduledTask; tasks: ScheduledTask[] }> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.SCHEDULER);
      const collection = SchedulerCollectionSchema.parse(raw[STORAGE_KEYS.SCHEDULER]);
      const idx = collection.tasks.findIndex((t) => t.id === input.id);
      if (idx === -1) {
        throw new CareerDotStorageError('VALIDATION_FAILED', 'Scheduled task not found.');
      }
      const existing = collection.tasks[idx];
      if (!existing) {
        throw new CareerDotStorageError('VALIDATION_FAILED', 'Scheduled task not found.');
      }
      const existingWithoutError = { ...existing };
      delete existingWithoutError.alarmSyncError;
      const updated = ScheduledTaskSchema.parse({
        ...existingWithoutError,
        name: input.name,
        kind: input.kind,
        enabled: input.enabled,
        notificationsEnabled: input.notificationsEnabled,
        weekdays: [...input.weekdays].sort((a, b) => a - b),
        timeOfDay: input.timeOfDay,
        scheduleRevision: (existing.scheduleRevision ?? 1) + 1,
        eligibleAfter: now.toISOString(),
        updatedAt: now.toISOString(),
      });
      const nextTasks = collection.tasks.map((t) => (t.id === input.id ? updated : t));
      await this.adapter.set({
        [STORAGE_KEYS.SCHEDULER]: { ...collection, tasks: nextTasks },
      });
      return { task: updated, tasks: nextTasks };
    });
  }

  async toggleScheduledTask(
    taskId: string,
    enabled: boolean,
    now: Date = new Date(),
  ): Promise<{ task: ScheduledTask; tasks: ScheduledTask[] }> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.SCHEDULER);
      const collection = SchedulerCollectionSchema.parse(raw[STORAGE_KEYS.SCHEDULER]);
      const existing = collection.tasks.find((t) => t.id === taskId);
      if (!existing) {
        throw new CareerDotStorageError('VALIDATION_FAILED', 'Scheduled task not found.');
      }
      const existingWithoutError = { ...existing };
      delete existingWithoutError.alarmSyncError;
      const updated = ScheduledTaskSchema.parse({
        ...existingWithoutError,
        enabled,
        scheduleRevision: (existing.scheduleRevision ?? 1) + 1,
        ...(enabled ? { eligibleAfter: now.toISOString() } : {}),
        updatedAt: now.toISOString(),
      });
      const nextTasks = collection.tasks.map((t) => (t.id === taskId ? updated : t));
      await this.adapter.set({
        [STORAGE_KEYS.SCHEDULER]: { ...collection, tasks: nextTasks },
      });
      return { task: updated, tasks: nextTasks };
    });
  }

  async deleteScheduledTask(taskId: string, now: Date = new Date()): Promise<ScheduledTask[]> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get(STORAGE_KEYS.SCHEDULER);
      const collection = SchedulerCollectionSchema.parse(raw[STORAGE_KEYS.SCHEDULER]);
      const nextTasks = collection.tasks.filter((t) => t.id !== taskId);
      await this.adapter.set({
        [STORAGE_KEYS.SCHEDULER]: { ...collection, tasks: nextTasks },
      });
      return nextTasks;
    });
  }

  async claimTaskExecution(
    taskId: string,
    executionKey: string,
    triggerSource: TriggerSource,
    scheduledFor: Date,
    now: Date = new Date(),
  ): Promise<ClaimExecutionResult | SkipExecutionResult> {
    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get([
        STORAGE_KEYS.META,
        STORAGE_KEYS.SCHEDULER,
        STORAGE_KEYS.SETTINGS,
      ]);
      const meta = await readValidatedMeta(this.adapter);
      const collection = SchedulerCollectionSchema.parse(raw[STORAGE_KEYS.SCHEDULER]);
      const settings = UserSettingsSchema.parse(raw[STORAGE_KEYS.SETTINGS]);

      const task = collection.tasks.find((t) => t.id === taskId);
      if (!task) {
        return { claimed: false, reason: 'not_found' };
      }
      if (triggerSource !== 'manual' && !task.enabled) {
        return { claimed: false, reason: 'disabled' };
      }
      if (triggerSource === 'scheduled') {
        const eligibleBoundary = new Date(task.eligibleAfter ?? task.createdAt).getTime();
        if (scheduledFor.getTime() < eligibleBoundary) {
          return { claimed: false, reason: 'stale_occurrence' };
        }
        if (!task.weekdays.includes(scheduledFor.getDay())) {
          return { claimed: false, reason: 'stale_occurrence' };
        }
        const [hStr, mStr] = task.timeOfDay.split(':');
        const dstCandidate = new Date(
          scheduledFor.getFullYear(),
          scheduledFor.getMonth(),
          scheduledFor.getDate(),
          Number(hStr),
          Number(mStr),
          0,
          0,
        );
        if (
          dstCandidate.getHours() !== scheduledFor.getHours() ||
          dstCandidate.getMinutes() !== scheduledFor.getMinutes()
        ) {
          return { claimed: false, reason: 'stale_occurrence' };
        }
      }
      if (
        triggerSource !== 'manual' &&
        task.lastHandledOccurrenceAt &&
        scheduledFor.getTime() <= new Date(task.lastHandledOccurrenceAt).getTime()
      ) {
        return { claimed: false, reason: 'duplicate' };
      }
      if (collection.completedKeys.includes(executionKey)) {
        return { claimed: false, reason: 'duplicate' };
      }
      const existingLog = collection.logs.find((l) => l.executionKey === executionKey);
      if (existingLog) {
        return {
          claimed: false,
          reason: existingLog.status === 'running' ? 'already_running' : 'duplicate',
        };
      }

      const logId = crypto.randomUUID();
      const runningLog = ExecutionLogSchema.parse({
        id: logId,
        taskId: task.id,
        taskName: task.name,
        executionKey,
        triggerSource,
        scheduledFor: scheduledFor.toISOString(),
        status: 'running',
        startedAt: now.toISOString(),
      });

      const nextWatermark =
        triggerSource === 'manual'
          ? task.lastHandledOccurrenceAt
          : task.lastHandledOccurrenceAt &&
              new Date(task.lastHandledOccurrenceAt).getTime() > scheduledFor.getTime()
            ? task.lastHandledOccurrenceAt
            : scheduledFor.toISOString();

      const nextTasks = collection.tasks.map((t) =>
        t.id === task.id
          ? {
              ...t,
              lastStatus: 'running' as const,
              ...(nextWatermark ? { lastHandledOccurrenceAt: nextWatermark } : {}),
            }
          : t,
      );
      const nextLogs = applyExecutionLogRetention([...collection.logs, runningLog]);

      await this.adapter.set({
        [STORAGE_KEYS.SCHEDULER]: {
          ...collection,
          tasks: nextTasks,
          logs: nextLogs,
        },
      });

      return {
        claimed: true,
        logId,
        task,
        workspaceEpoch: meta.workspaceEpoch ?? '',
        scheduleRevision: task.scheduleRevision ?? 1,
        globalNotificationsEnabled: settings.notificationsEnabled,
      };
    });
  }

  async completeTaskExecution(
    logId: string,
    taskId: string,
    expectedWorkspaceEpoch: string,
    expectedScheduleRevision: number,
    triggerSource: TriggerSource,
    executionKey: string,
    status: Exclude<ExecutionStatus, 'pending' | 'running'>,
    message: string | undefined,
    now: Date = new Date(),
  ): Promise<boolean> {
    return this.enqueueWrite(async () => {
      const raw = await this.adapter.get([STORAGE_KEYS.META, STORAGE_KEYS.SCHEDULER]);
      const meta = await readValidatedMeta(this.adapter).catch(() => null);
      if (!meta || (meta.workspaceEpoch ?? '') !== expectedWorkspaceEpoch) {
        return false;
      }
      const parsed = SchedulerCollectionSchema.safeParse(raw[STORAGE_KEYS.SCHEDULER]);
      if (!parsed.success) {
        return false;
      }
      const collection = parsed.data;
      const task = collection.tasks.find((t) => t.id === taskId);
      if (!task) {
        return false;
      }
      if (triggerSource !== 'manual' && (task.scheduleRevision ?? 1) !== expectedScheduleRevision) {
        return false;
      }
      const hasLog = collection.logs.some((l) => l.id === logId);
      if (!hasLog) {
        return false;
      }

      const iso = now.toISOString();
      const nextLogs = collection.logs.map((l) =>
        l.id === logId
          ? ExecutionLogSchema.parse({
              ...l,
              status,
              finishedAt: iso,
              ...(message ? { message } : {}),
            })
          : l,
      );
      const nextTasks = collection.tasks.map((t) =>
        t.id === taskId ? { ...t, lastRunAt: iso, lastStatus: status } : t,
      );
      const nextCompleted = collection.completedKeys.includes(executionKey)
        ? collection.completedKeys
        : [...collection.completedKeys, executionKey].slice(-MAX_COMPLETED_EXECUTION_KEYS);

      await this.adapter.set({
        [STORAGE_KEYS.SCHEDULER]: {
          tasks: nextTasks,
          logs: nextLogs,
          completedKeys: nextCompleted,
        },
      });
      return true;
    });
  }

  async applyRecoveryPlan(
    computeDue: (task: ScheduledTask, now: Date) => { occurrence: Date; key: string } | null,
    now: Date = new Date(),
    options: ApplyRecoveryOptions = {},
  ): Promise<RecoveryPlan> {
    const treatRunningAsStale = options.treatRunningAsStale ?? false;
    const staleThresholdMs = options.staleThresholdMs ?? 2 * 60_000;

    return this.enqueueWrite(async () => {
      await initializeOrMigrateStorage(this.adapter, { now });
      const raw = await this.adapter.get([STORAGE_KEYS.SCHEDULER, STORAGE_KEYS.SETTINGS]);
      const collection = SchedulerCollectionSchema.parse(raw[STORAGE_KEYS.SCHEDULER]);
      const settings = UserSettingsSchema.parse(raw[STORAGE_KEYS.SETTINGS]);

      let recoveredStaleCount = 0;
      let markedMissedCount = 0;
      const dueRecoveryRuns: RecoveryPlan['dueRecoveryRuns'] = [];
      const iso = now.toISOString();
      const affectedTaskStatus = new Map<string, ExecutionStatus>();
      const updatedWatermarks = new Map<string, string>();
      const nextCompleted = [...collection.completedKeys];

      // 1. Transition stale 'running' logs to 'uncertain' without clobbering active in-flight runs.
      let nextLogs = collection.logs.map((log) => {
        if (log.status === 'running') {
          const ageMs = now.getTime() - new Date(log.startedAt).getTime();
          if (!treatRunningAsStale && ageMs < staleThresholdMs) {
            return log;
          }
          recoveredStaleCount += 1;
          affectedTaskStatus.set(log.taskId, 'uncertain');
          if (!nextCompleted.includes(log.executionKey)) {
            nextCompleted.push(log.executionKey);
          }
          return ExecutionLogSchema.parse({
            ...log,
            status: 'uncertain',
            finishedAt: iso,
            message: 'Execution interrupted before completion; status uncertain.',
          });
        }
        return log;
      });

      // 2. Check latest due occurrence for each enabled task against eligibility boundary,
      // watermark, and grace window.
      const graceMs = settings.graceWindowMinutes * 60_000;
      for (const task of collection.tasks) {
        if (!task.enabled) {
          continue;
        }
        const due = computeDue(task, now);
        if (!due) {
          continue;
        }
        const eligibleBoundary = new Date(task.eligibleAfter ?? task.createdAt).getTime();
        if (due.occurrence.getTime() < eligibleBoundary) {
          continue;
        }
        if (
          task.lastHandledOccurrenceAt &&
          due.occurrence.getTime() <= new Date(task.lastHandledOccurrenceAt).getTime()
        ) {
          continue;
        }
        const alreadyRecorded =
          nextCompleted.includes(due.key) || nextLogs.some((l) => l.executionKey === due.key);
        if (alreadyRecorded) {
          continue;
        }

        const ageMs = now.getTime() - due.occurrence.getTime();
        if (ageMs <= graceMs && task.missedRunPolicy === 'notify_within_grace') {
          dueRecoveryRuns.push({ task, scheduledFor: due.occurrence, executionKey: due.key });
        } else {
          markedMissedCount += 1;
          affectedTaskStatus.set(task.id, 'missed');
          updatedWatermarks.set(task.id, due.occurrence.toISOString());
          nextCompleted.push(due.key);
          nextLogs = applyExecutionLogRetention([
            ...nextLogs,
            ExecutionLogSchema.parse({
              id: crypto.randomUUID(),
              taskId: task.id,
              taskName: task.name,
              executionKey: due.key,
              triggerSource: 'recovery',
              scheduledFor: due.occurrence.toISOString(),
              status: 'missed',
              startedAt: iso,
              finishedAt: iso,
              message: `Missed scheduled time (${String(Math.round(ageMs / 60_000))} min past due; outside ${String(settings.graceWindowMinutes)} min grace window).`,
            }),
          ]);
        }
      }

      const nextTasks = collection.tasks.map((task) => {
        const updatedStatus = affectedTaskStatus.get(task.id);
        const watermark = updatedWatermarks.get(task.id);
        if (!updatedStatus && !watermark) {
          return task;
        }
        return {
          ...task,
          ...(updatedStatus ? { lastStatus: updatedStatus } : {}),
          ...(watermark ? { lastHandledOccurrenceAt: watermark } : {}),
        };
      });

      if (recoveredStaleCount > 0 || markedMissedCount > 0) {
        await this.adapter.set({
          [STORAGE_KEYS.SCHEDULER]: {
            tasks: nextTasks,
            logs: nextLogs,
            completedKeys: nextCompleted.slice(-MAX_COMPLETED_EXECUTION_KEYS),
          },
        });
      }

      return {
        tasks: nextTasks,
        recoveredStaleCount,
        markedMissedCount,
        dueRecoveryRuns,
      };
    });
  }

  async updateTaskAlarmErrors(errorsByTaskId: Record<string, string>): Promise<void> {
    await this.enqueueWrite(async () => {
      const raw = await this.adapter.get(STORAGE_KEYS.SCHEDULER);
      const parsed = SchedulerCollectionSchema.safeParse(raw[STORAGE_KEYS.SCHEDULER]);
      if (!parsed.success) {
        return;
      }
      let changed = false;
      const nextTasks: ScheduledTask[] = [];
      for (const task of parsed.data.tasks) {
        const err = errorsByTaskId[task.id];
        if (err) {
          if (task.alarmSyncError !== err) {
            changed = true;
            nextTasks.push({ ...task, alarmSyncError: err });
          } else {
            nextTasks.push(task);
          }
        } else if (task.alarmSyncError !== undefined) {
          changed = true;
          const rest = { ...task };
          delete rest.alarmSyncError;
          nextTasks.push(rest);
        } else {
          nextTasks.push(task);
        }
      }
      if (changed) {
        await this.adapter.set({
          [STORAGE_KEYS.SCHEDULER]: { ...parsed.data, tasks: nextTasks },
        });
      }
    });
  }
}

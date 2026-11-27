import { ThemePreferenceSchema, type ThemePreference } from '@/src/shared/theme/theme';
import { configureStorageAccessLevel, type StorageAdapter } from './adapter';
import { buildBackupBundle, parseAndPreviewBackup, type BackupImportPreview } from './backup';
import { CareerDotStorageError } from './errors';
import { PRE_MIGRATION_BACKUP_KEY, STORAGE_KEYS } from './keys';
import { initializeOrMigrateStorage, type InitializeStorageResult } from './migrations';
import {
  applyExecutionLogRetention,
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
  ProfileCollectionSchema,
  ProfileSnapshotSchema,
  SchedulerCollectionSchema,
  UserSettingsSchema,
  createDefaultMeta,
  createDefaultWorkspaceData,
  type CareerDotBackupV1,
  type ExecutionLog,
  type ProfileSnapshot,
  type UserSettings,
} from './schemas';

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
      };

      // Restored automation safety: disable Naukri integration and all scheduled tasks
      // until the user explicitly reviews and re-enables them.
      const { data } = backup;
      const safeSettings: UserSettings = {
        ...data.settings,
        naukriIntegrationEnabled: false,
      };
      const safeScheduler = {
        ...data.scheduler,
        tasks: data.scheduler.tasks.map((task) => ({ ...task, enabled: false })),
      };

      await this.adapter.set({
        [STORAGE_KEYS.META]: nextMeta,
        [STORAGE_KEYS.SETTINGS]: safeSettings,
        [STORAGE_KEYS.PROFILE]: data.profile,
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
          draft: collection.draft,
          snapshots: nextSnapshots,
        },
      });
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
          tasks: collection.tasks,
          logs: nextLogs,
        },
      });
    });
  }
}

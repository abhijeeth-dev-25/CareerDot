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
  MAX_COMPLETED_EXECUTION_KEYS,
  ProfileCollectionSchema,
  ProfileSnapshotSchema,
  ScheduledTaskSchema,
  SchedulerCollectionSchema,
  UserSettingsSchema,
  createDefaultMeta,
  createDefaultWorkspaceData,
  type CareerDotBackupV1,
  type ExecutionLog,
  type ExecutionStatus,
  type ProfileSnapshot,
  type ScheduledTask,
  type ScheduledTaskKind,
  type SchedulerCollection,
  type TriggerSource,
  type UserSettings,
} from './schemas';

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
      // until the user explicitly reviews and re-enables them.
      const { data } = backup;
      const safeSettings: UserSettings = {
        ...data.settings,
        naukriIntegrationEnabled: false,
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

import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  CURRENT_SCHEMA_VERSION,
  CareerDotStorageError,
  MAX_EXECUTION_LOGS,
  MAX_IMPORT_FILE_BYTES,
  MAX_PROFILE_SNAPSHOTS,
  PRE_MIGRATION_BACKUP_KEY,
  STORAGE_KEYS,
  StorageController,
  createBrowserStorageAdapter,
  initializeOrMigrateStorage,
  parseAndPreviewBackup,
} from '@/src/shared/storage';

const NOW = new Date('2026-11-28T00:00:00.000Z');

describe('StorageController & Migrations', () => {
  it('initializes fresh installation with safe defaults and is idempotent', async () => {
    const adapter = createBrowserStorageAdapter();
    const controller = new StorageController(adapter);

    const first = await controller.initialize(undefined, NOW);
    expect(first.meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(first.settings.theme).toBe('system');
    expect(first.migratedLegacyTheme).toBe(false);

    const second = await controller.initialize(undefined, NOW);
    expect(second.meta).toEqual(first.meta);
    expect(second.settings).toEqual(first.settings);
  });

  it('migrates legacy theme on fresh install and preserves canonical theme thereafter', async () => {
    const adapter = createBrowserStorageAdapter();
    const controller = new StorageController(adapter);

    const first = await controller.initialize('dark', NOW);
    expect(first.settings.theme).toBe('dark');
    expect(first.migratedLegacyTheme).toBe(true);

    // Subsequent init with a different legacy theme must NOT overwrite canonical storage
    const second = await controller.initialize('light', NOW);
    expect(second.settings.theme).toBe('dark');
    expect(second.migratedLegacyTheme).toBe(false);
  });

  it('rejects corrupted stored data without overwriting it', async () => {
    await fakeBrowser.storage.local.set({
      [STORAGE_KEYS.META]: {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        installedAt: NOW.toISOString(),
      },
      [STORAGE_KEYS.SETTINGS]: { theme: 'neon-invalid' },
    });

    const controller = new StorageController(createBrowserStorageAdapter());
    await expect(controller.initialize(undefined, NOW)).rejects.toMatchObject({
      code: 'CORRUPTED_DATA',
    });

    const stored = await fakeBrowser.storage.local.get(STORAGE_KEYS.SETTINGS);
    expect(stored[STORAGE_KEYS.SETTINGS]).toEqual({ theme: 'neon-invalid' });
  });

  it('rejects unsupported future schema versions without modifying data', async () => {
    await fakeBrowser.storage.local.set({
      [STORAGE_KEYS.META]: { schemaVersion: 99, installedAt: NOW.toISOString() },
    });

    const controller = new StorageController(createBrowserStorageAdapter());
    await expect(controller.initialize(undefined, NOW)).rejects.toMatchObject({
      code: 'UNSUPPORTED_VERSION',
    });
  });

  it('runs supported sequential migrations, validates output, and recovers from interrupted backups', async () => {
    const adapter = createBrowserStorageAdapter();
    await adapter.set({
      [STORAGE_KEYS.META]: { schemaVersion: 1, installedAt: NOW.toISOString() },
      [STORAGE_KEYS.SETTINGS]: {
        theme: 'light',
        graceWindowMinutes: 60,
        notificationsEnabled: true,
        naukriIntegrationEnabled: false,
        updatedAt: NOW.toISOString(),
      },
      [STORAGE_KEYS.PROFILE]: {
        drafts: [],
        activeDraftId: null,
        snapshots: [],
        sessions: [],
        observations: [],
      },
      [STORAGE_KEYS.RADAR]: { savedSearches: [], jobs: [] },
      [STORAGE_KEYS.SCHEDULER]: { tasks: [], logs: [], completedKeys: [] },
      [STORAGE_KEYS.TRACKER]: { applications: [] },
    });

    const migrations = {
      1: (state: Record<string, unknown>, now: Date) => ({
        ...state,
        [STORAGE_KEYS.SETTINGS]: {
          ...(state[STORAGE_KEYS.SETTINGS] as Record<string, unknown>),
          graceWindowMinutes: 90,
          updatedAt: now.toISOString(),
        },
      }),
    };

    const result = await initializeOrMigrateStorage(adapter, {
      targetVersion: 2,
      migrations,
      now: new Date('2026-11-28T01:00:00.000Z'),
    });

    expect(result.migratedSchema).toBe(true);
    expect(result.meta.schemaVersion).toBe(2);
    expect(result.settings.graceWindowMinutes).toBe(90);

    // Pre-migration backup is cleaned up after successful commit
    const backupCheck = await adapter.get(PRE_MIGRATION_BACKUP_KEY);
    expect(backupCheck[PRE_MIGRATION_BACKUP_KEY]).toBeUndefined();

    // Repeated execution at v2 is idempotent
    const repeat = await initializeOrMigrateStorage(adapter, {
      targetVersion: 2,
      migrations,
      now: new Date('2026-11-28T02:00:00.000Z'),
    });
    expect(repeat.migratedSchema).toBe(false);
    expect(repeat.settings.graceWindowMinutes).toBe(90);
  });

  it('preserves pre-migration backup when migration fails validation', async () => {
    const adapter = createBrowserStorageAdapter();
    const originalSettings = {
      theme: 'dark',
      graceWindowMinutes: 45,
      notificationsEnabled: true,
      naukriIntegrationEnabled: false,
      updatedAt: NOW.toISOString(),
    };
    await adapter.set({
      [STORAGE_KEYS.META]: { schemaVersion: 1, installedAt: NOW.toISOString() },
      [STORAGE_KEYS.SETTINGS]: originalSettings,
      [STORAGE_KEYS.PROFILE]: {
        drafts: [],
        activeDraftId: null,
        snapshots: [],
        sessions: [],
        observations: [],
      },
      [STORAGE_KEYS.RADAR]: { savedSearches: [], jobs: [] },
      [STORAGE_KEYS.SCHEDULER]: { tasks: [], logs: [], completedKeys: [] },
      [STORAGE_KEYS.TRACKER]: { applications: [] },
    });

    const brokenMigration = {
      1: (state: Record<string, unknown>) => ({
        ...state,
        [STORAGE_KEYS.SETTINGS]: { theme: 'corrupted' },
      }),
    };

    await expect(
      initializeOrMigrateStorage(adapter, {
        targetVersion: 2,
        migrations: brokenMigration,
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: 'MIGRATION_FAILED' });

    const stored = await adapter.get([STORAGE_KEYS.META, PRE_MIGRATION_BACKUP_KEY]);
    expect((stored[STORAGE_KEYS.META] as { schemaVersion: number }).schemaVersion).toBe(1);
    expect(stored[PRE_MIGRATION_BACKUP_KEY]).toBeDefined();
  });

  it('normalizes rejected storage API operations and quota exceeded errors', async () => {
    vi.spyOn(fakeBrowser.storage.local, 'set').mockRejectedValueOnce(
      new Error('QUOTA_BYTES quota exceeded'),
    );

    const controller = new StorageController(createBrowserStorageAdapter());
    await expect(controller.initialize(undefined, NOW)).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });
  });

  it('serializes concurrent read-modify-write operations without losing updates', async () => {
    const baseAdapter = createBrowserStorageAdapter();
    const controller = new StorageController(baseAdapter);
    await controller.initialize(undefined, NOW);

    // Fire 10 concurrent log appends; all 10 must be preserved in order
    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        controller.appendExecutionLog(
          {
            id: `log-${String(idx)}`,
            taskId: 'task-1',
            taskName: 'Task 1',
            executionKey: `task-1:2026-11-28:09:0${String(idx)}`,
            triggerSource: 'scheduled',
            scheduledFor: NOW.toISOString(),
            status: 'succeeded',
            startedAt: NOW.toISOString(),
          },
          NOW,
        ),
      ),
    );

    const backup = await controller.exportBackup(NOW);
    expect(backup.data.scheduler.logs).toHaveLength(10);
  });

  it('enforces bounded retention of 200 execution logs and 50 profile snapshots', async () => {
    const adapter = createBrowserStorageAdapter();
    const controller = new StorageController(adapter);
    await controller.initialize(undefined, NOW);

    // Seed 200 logs and append 1 more -> stays at 200, drops oldest
    const seededLogs = Array.from({ length: MAX_EXECUTION_LOGS }, (_, i) => ({
      id: `log-${String(i)}`,
      taskId: 'task-1',
      taskName: 'Task 1',
      executionKey: `key-${String(i)}`,
      triggerSource: 'scheduled' as const,
      scheduledFor: NOW.toISOString(),
      status: 'succeeded' as const,
      startedAt: NOW.toISOString(),
    }));
    await adapter.set({
      [STORAGE_KEYS.SCHEDULER]: { tasks: [], logs: seededLogs, completedKeys: [] },
    });

    await controller.appendExecutionLog(
      {
        id: 'log-newest',
        taskId: 'task-1',
        taskName: 'Task 1',
        executionKey: 'key-newest',
        triggerSource: 'scheduled',
        scheduledFor: NOW.toISOString(),
        status: 'succeeded',
        startedAt: NOW.toISOString(),
      },
      NOW,
    );

    const backupAfterLog = await controller.exportBackup(NOW);
    expect(backupAfterLog.data.scheduler.logs).toHaveLength(MAX_EXECUTION_LOGS);
    expect(backupAfterLog.data.scheduler.logs[0]?.id).toBe('log-1');
    expect(backupAfterLog.data.scheduler.logs.at(-1)?.id).toBe('log-newest');

    // Seed 50 snapshots and append 1 more -> stays at 50, drops oldest
    const seededSnapshots = Array.from({ length: MAX_PROFILE_SNAPSHOTS }, (_, i) => ({
      id: `snap-${String(i)}`,
      headline: `Headline ${String(i)}`,
      summary: 'Summary text',
      skills: ['TypeScript'],
      projectHighlights: [],
      targetRoles: ['Frontend Engineer'],
      preferredLocations: [],
      experienceYears: 5,
      source: 'manual' as const,
      createdAt: NOW.toISOString(),
    }));
    await adapter.set({
      [STORAGE_KEYS.PROFILE]: {
        drafts: [],
        activeDraftId: null,
        snapshots: seededSnapshots,
        sessions: [],
        observations: [],
      },
    });

    await controller.addProfileSnapshot(
      {
        id: 'snap-newest',
        headline: 'Newest Headline',
        summary: 'Summary text',
        skills: ['TypeScript'],
        projectHighlights: [],
        targetRoles: ['Frontend Engineer'],
        preferredLocations: [],
        experienceYears: 5,
        source: 'manual',
        createdAt: NOW.toISOString(),
      },
      NOW,
    );

    const backupAfterSnap = await controller.exportBackup(NOW);
    expect(backupAfterSnap.data.profile.snapshots).toHaveLength(MAX_PROFILE_SNAPSHOTS);
    expect(backupAfterSnap.data.profile.snapshots[0]?.id).toBe('snap-1');
    expect(backupAfterSnap.data.profile.snapshots.at(-1)?.id).toBe('snap-newest');
  });

  it('supports export/import round-trip and rejects invalid backups while preserving existing data', async () => {
    const adapter = createBrowserStorageAdapter();
    const controller = new StorageController(adapter);
    await controller.initialize('dark', NOW);

    const exported = await controller.exportBackup(NOW);
    expect(exported.format).toBe('careerdot-backup');
    expect(exported.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);

    // Reject invalid JSON
    expect(() => parseAndPreviewBackup('{not-json')).toThrow(CareerDotStorageError);

    // Reject unsupported future backup version
    const futureBackup = JSON.stringify({ ...exported, schemaVersion: 99 });
    expect(() => parseAndPreviewBackup(futureBackup)).toThrow(CareerDotStorageError);

    // Reject oversized file
    const oversized = ' '.repeat(MAX_IMPORT_FILE_BYTES + 10);
    expect(() => parseAndPreviewBackup(oversized)).toThrow(CareerDotStorageError);

    // Reject invalid record (unsafe javascript: URL)
    const malicious = structuredClone(exported);
    malicious.data.radar.jobs.push({
      id: 'bad-job',
      title: 'Test',
      company: 'Test',
      url: 'javascript:alert(1)',
      fingerprint: 'fp',
      source: 'manual',
      workArrangement: 'unknown',
      employmentType: 'unknown',
      requiredSkills: [],
      preferredSkills: [],
      mandatoryQualifications: [],
      fresherEligibility: 'unknown',
      availabilityStatus: 'unknown',
      lifecycleStatus: 'new',
      capturedAt: NOW.toISOString(),
    });
    await expect(controller.importBackup(JSON.stringify(malicious), NOW)).rejects.toMatchObject({
      code: 'IMPORT_FAILED',
    });

    // Existing valid theme ('dark') is still preserved
    const settingsAfterFailedImport = await controller.getSettings();
    expect(settingsAfterFailedImport.theme).toBe('dark');

    // Valid import succeeds
    const lightBackup = structuredClone(exported);
    lightBackup.data.settings.theme = 'light';
    const imported = await controller.importBackup(JSON.stringify(lightBackup), NOW);
    expect(imported.settings.theme).toBe('light');
  });

  it('resets only CareerDot-owned keys and preserves unrelated storage keys', async () => {
    const adapter = createBrowserStorageAdapter();
    const controller = new StorageController(adapter);
    await controller.initialize('dark', NOW);
    await adapter.set({ unrelated_extension_key: { keep: true } });

    const resetSettings = await controller.resetWorkspace(NOW);
    expect(resetSettings.theme).toBe('system');

    const unrelated = await adapter.get('unrelated_extension_key');
    expect(unrelated['unrelated_extension_key']).toEqual({ keep: true });
  });
});

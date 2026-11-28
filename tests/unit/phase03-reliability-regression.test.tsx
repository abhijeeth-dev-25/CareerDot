import { render, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import {
  PRE_MIGRATION_BACKUP_KEY,
  STORAGE_KEYS,
  StorageController,
  WorkspaceDataSchema,
  createBrowserStorageAdapter,
  initializeOrMigrateStorage,
  parseAndPreviewBackup,
} from '@/src/shared/storage';
import { ThemeProvider } from '@/src/shared/theme/ThemeProvider';
import { LEGACY_THEME_STORAGE_KEY } from '@/src/shared/theme/theme';

const NOW = new Date('2026-11-28T00:00:00.000Z');
const RUNTIME_ID = 'careerdot-ext-id';
const BASE_URL = `chrome-extension://${RUNTIME_ID}/`;

describe('Phase 03 reliability & security regressions', () => {
  it('migrates legacy theme even if background initialized storage before Popup/Dashboard opened', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());

    // 1. Background onInstalled/onStartup initializes first (no DOM localStorage access)
    const bgInit = await controller.initialize(undefined, NOW);
    expect(bgInit.settings.theme).toBe('system');
    expect(bgInit.meta.legacyThemeChecked).toBe(false);

    // 2. Popup or Dashboard opens with legacy careerdot.theme.v1 = 'dark'
    const uiInit = await controller.initialize('dark', NOW, true);
    expect(uiInit.settings.theme).toBe('dark');
    expect(uiInit.migratedLegacyTheme).toBe(true);
    expect(uiInit.meta.legacyThemeChecked).toBe(true);

    // 3. Subsequent init from another context does not overwrite
    const secondUiInit = await controller.initialize('light', NOW, true);
    expect(secondUiInit.settings.theme).toBe('dark');
    expect(secondUiInit.migratedLegacyTheme).toBe(false);
  });

  it('does not overwrite an explicitly saved canonical system theme with stale legacy theme', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize(undefined, NOW);
    await controller.setTheme('system', NOW);

    const uiInit = await controller.initialize('dark', NOW, true);
    expect(uiInit.settings.theme).toBe('system');
    expect(uiInit.migratedLegacyTheme).toBe(false);
  });

  it('handles concurrent initialization calls safely without losing legacy theme migration', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    const [r1, r2] = await Promise.all([
      controller.initialize('dark', NOW, true),
      controller.initialize('light', NOW, true),
    ]);
    expect(r1.settings.theme).toBe('dark');
    expect(r2.settings.theme).toBe('dark');
  });

  it('does not remove legacy localStorage theme if background init fails', async () => {
    window.localStorage.setItem(LEGACY_THEME_STORAGE_KEY, 'dark');
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockRejectedValueOnce(new Error('SW offline'));

    render(
      <ThemeProvider>
        <div>test</div>
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY)).toBe('dark');
    });
  });

  it('preserves existing data when migration backup creation fails or storage writes reject', async () => {
    const adapter = createBrowserStorageAdapter();
    await adapter.set({
      [STORAGE_KEYS.META]: { schemaVersion: 1, installedAt: NOW.toISOString() },
      [STORAGE_KEYS.SETTINGS]: {
        theme: 'dark',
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

    const spy = vi
      .spyOn(fakeBrowser.storage.local, 'set')
      .mockRejectedValueOnce(new Error('Write rejected'));

    await expect(
      initializeOrMigrateStorage(adapter, {
        targetVersion: 2,
        migrations: { 1: (s) => s },
        now: NOW,
      }),
    ).rejects.toMatchObject({ code: 'STORAGE_WRITE_FAILED' });

    spy.mockRestore();
    const meta = (await adapter.get(STORAGE_KEYS.META))[STORAGE_KEYS.META] as {
      schemaVersion: number;
    };
    expect(meta.schemaVersion).toBe(1);
  });

  it('recovers from interrupted migration via PRE_MIGRATION_BACKUP_KEY and cleans up leftover markers', async () => {
    const adapter = createBrowserStorageAdapter();
    await adapter.set({
      [STORAGE_KEYS.META]: { schemaVersion: 1, installedAt: NOW.toISOString() },
      [PRE_MIGRATION_BACKUP_KEY]: {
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
      },
    });

    const migrated = await initializeOrMigrateStorage(adapter, {
      targetVersion: 2,
      migrations: { 1: (s) => s },
      now: NOW,
    });
    expect(migrated.migratedSchema).toBe(true);
    expect(migrated.meta.schemaVersion).toBe(2);
    expect((await adapter.get(PRE_MIGRATION_BACKUP_KEY))[PRE_MIGRATION_BACKUP_KEY]).toBeUndefined();

    // Leftover recovery marker at current version is also cleaned up
    await adapter.set({ [PRE_MIGRATION_BACKUP_KEY]: { stale: true } });
    await initializeOrMigrateStorage(adapter, { targetVersion: 2, now: NOW });
    expect((await adapter.get(PRE_MIGRATION_BACKUP_KEY))[PRE_MIGRATION_BACKUP_KEY]).toBeUndefined();
  });

  it('preserves existing valid data if import or reset write fails and does not poison the queue', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('dark', NOW, true);

    const exported = await controller.exportBackup(NOW);
    const modified = structuredClone(exported);
    modified.data.settings.theme = 'light';

    const failOnce = vi
      .spyOn(fakeBrowser.storage.local, 'set')
      .mockRejectedValueOnce(new Error('QuotaExceededError'));

    await expect(controller.importBackup(JSON.stringify(modified), NOW)).rejects.toMatchObject({
      code: 'QUOTA_EXCEEDED',
    });
    failOnce.mockRestore();

    // Existing 'dark' theme is intact and queue is NOT poisoned
    expect((await controller.getSettings()).theme).toBe('dark');
    const updated = await controller.setTheme('light', NOW);
    expect(updated.theme).toBe('light');
  });

  it('rejects orphaned applications, duplicate IDs, and duplicate weekdays in schemas and backup import', () => {
    const base = {
      settings: {
        theme: 'system' as const,
        graceWindowMinutes: 60,
        notificationsEnabled: true,
        naukriIntegrationEnabled: false,
        updatedAt: NOW.toISOString(),
      },
      profile: {
        drafts: [],
        activeDraftId: null,
        snapshots: [],
        sessions: [],
        observations: [],
      },
      radar: {
        savedSearches: [],
        jobs: [
          {
            id: 'job-1',
            title: 'Engineer',
            company: 'Acme',
            url: 'https://example.com/1',
            fingerprint: 'fp-1',
            source: 'manual' as const,
            capturedAt: NOW.toISOString(),
          },
        ],
      },
      scheduler: {
        tasks: [
          {
            id: 'task-1',
            name: 'Review',
            kind: 'profile_review' as const,
            enabled: true,
            notificationsEnabled: true,
            weekdays: [1, 1],
            timeOfDay: '09:00',
            missedRunPolicy: 'mark_missed' as const,
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
          },
        ],
        logs: [],
        completedKeys: [],
      },
      tracker: {
        applications: [
          {
            id: 'app-1',
            jobId: 'missing-job-id',
            status: 'saved' as const,
            statusHistory: [],
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
          },
        ],
      },
    };

    expect(WorkspaceDataSchema.safeParse(base).success).toBe(false);

    const backupJson = JSON.stringify({
      format: 'careerdot-backup',
      schemaVersion: 1,
      exportedAt: NOW.toISOString(),
      data: base,
    });
    expect(() => parseAndPreviewBackup(backupJson)).toThrow();
  });

  it('disables restored automation (tasks and naukri integration) on backup import', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    const exported = await controller.exportBackup(NOW);
    exported.data.settings.naukriIntegrationEnabled = true;
    exported.data.scheduler.tasks.push({
      id: 'task-1',
      name: 'Weekly Check',
      kind: 'profile_review',
      enabled: true,
      notificationsEnabled: true,
      recurrenceMode: 'weekly',
      weekdays: [1, 4],
      timeOfDay: '09:30',
      missedRunPolicy: 'mark_missed',
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });

    const imported = await controller.importBackup(JSON.stringify(exported), NOW);
    expect(imported.settings.naukriIntegrationEnabled).toBe(false);

    const after = await controller.exportBackup(NOW);
    expect(after.data.scheduler.tasks[0]?.enabled).toBe(false);
  });

  it('rejects sensitive storage reads and exports from non-extension-page paths', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());

    const sensitiveOps = [
      { type: 'STORAGE_INIT' },
      { type: 'STORAGE_GET_SETTINGS' },
      { type: 'STORAGE_GET_USAGE' },
      { type: 'STORAGE_EXPORT_BACKUP' },
    ];

    for (const msg of sensitiveOps) {
      const fromUnknownPath = await handleRuntimeMessage(
        msg,
        { id: RUNTIME_ID, url: `${BASE_URL}content-script.js` },
        RUNTIME_ID,
        BASE_URL,
        '0.1.0',
        controller,
        NOW,
      );
      expect(fromUnknownPath).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });
    }
  });
});

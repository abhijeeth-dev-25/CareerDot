import { describe, expect, it } from 'vitest';
import {
  PRE_MIGRATION_BACKUP_KEY,
  STORAGE_KEYS,
  StorageController,
  createBrowserStorageAdapter,
  initializeOrMigrateStorage,
} from '@/src/shared/storage';

const NOW = new Date('2026-11-28T00:00:00.000Z');

describe('Phase 03 final prerequisites', () => {
  it('reimports a large valid pretty-printed exported backup including envelope overhead', async () => {
    const adapter = createBrowserStorageAdapter();
    const controller = new StorageController(adapter);
    await controller.initialize('dark', NOW, true);

    // Seed substantial valid profile & radar records
    const exported = await controller.exportBackup(NOW);
    exported.data.profile.drafts.push({
      id: 'draft-1',
      name: 'Staff Profile',
      headline: 'Staff Engineer | Distributed Systems & Chrome Extensions',
      summary: 'A'.repeat(3500),
      skills: Array.from({ length: 40 }, (_, i) => `Skill-${String(i)}`),
      projectHighlights: [],
      targetRoles: ['Staff Engineer', 'Principal Frontend Engineer'],
      preferredLocations: ['Remote'],
      experienceYears: 9,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
    exported.data.profile.activeDraftId = 'draft-1';

    const prettyJson = JSON.stringify(exported, null, 2);
    const result = await controller.importBackup(prettyJson, NOW);
    expect(result.settings.theme).toBe('dark');
    expect(result.preview.hasProfileDraft).toBe(true);
  });

  it('ignores stale migration recovery markers whose fromVersion does not match current meta.schemaVersion', async () => {
    const adapter = createBrowserStorageAdapter();
    await adapter.set({
      [STORAGE_KEYS.META]: { schemaVersion: 2, installedAt: NOW.toISOString() },
      [STORAGE_KEYS.SETTINGS]: {
        theme: 'dark',
        graceWindowMinutes: 90,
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
      // Stale v1 marker left behind from an older version
      [PRE_MIGRATION_BACKUP_KEY]: {
        fromVersion: 1,
        state: {
          [STORAGE_KEYS.SETTINGS]: {
            theme: 'light',
            graceWindowMinutes: 15,
            notificationsEnabled: false,
            naukriIntegrationEnabled: false,
            updatedAt: NOW.toISOString(),
          },
        },
      },
    });

    const res = await initializeOrMigrateStorage(adapter, {
      targetVersion: 3,
      migrations: { 2: (s) => s },
      now: NOW,
    });

    expect(res.migratedSchema).toBe(true);
    expect(res.meta.schemaVersion).toBe(3);
    // Must keep v2's 'dark' / 90, NOT restore v1's 'light' / 15
    expect(res.settings.theme).toBe('dark');
    expect(res.settings.graceWindowMinutes).toBe(90);
    expect((await adapter.get(PRE_MIGRATION_BACKUP_KEY))[PRE_MIGRATION_BACKUP_KEY]).toBeUndefined();
  });
});

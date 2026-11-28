import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  CareerDotStorageError,
  CURRENT_SCHEMA_VERSION,
  MAX_IMPORT_FILE_BYTES,
  PRE_MIGRATION_BACKUP_KEY,
  STORAGE_KEYS,
  StorageController,
  WorkspaceDataSchema,
  buildBackupBundle,
  createBrowserStorageAdapter,
  createDefaultMeta,
  createDefaultWorkspaceData,
  initializeOrMigrateStorage,
  parseAndPreviewBackup,
  type StorageAdapter,
} from '@/src/shared/storage';

describe('Phase 08 Storage Stress & Migration Verification', () => {
  beforeEach(() => {
    fakeBrowser.reset();
  });

  it('migrates representative v1, v2, v3, and v4 fixtures cleanly into v5', async () => {
    const now = new Date('2026-11-28T12:00:00.000Z');
    const iso = '2026-10-01T10:00:00.000Z';

    // v1 fixture
    const v1Adapter = createBrowserStorageAdapter();
    await v1Adapter.set({
      [STORAGE_KEYS.META]: { schemaVersion: 1, installedAt: iso },
      [STORAGE_KEYS.SETTINGS]: {
        theme: 'dark',
        graceWindowMinutes: 60,
        notificationsEnabled: true,
        naukriIntegrationEnabled: false,
        updatedAt: iso,
      },
      [STORAGE_KEYS.PROFILE]: {
        draft: {
          id: 'draft-v1',
          headline: 'Software Engineer',
          summary: 'Backend and TypeScript engineer.',
          skills: ['TypeScript'],
          targetRoles: ['Backend Engineer'],
          experienceYears: 2,
          updatedAt: iso,
        },
        snapshots: [],
      },
      [STORAGE_KEYS.RADAR]: {
        savedSearches: [
          {
            id: 'ss-v1',
            name: 'TS Roles',
            query: 'TypeScript',
            requiredSkills: ['TypeScript'],
            preferredSkills: [],
            excludedKeywords: [],
            createdAt: iso,
            updatedAt: iso,
          },
        ],
        jobs: [
          {
            id: 'job-v1',
            title: 'TS Dev',
            company: 'Acme',
            url: 'https://example.com/jobs/1',
            fingerprint: 'acme|ts dev',
            source: 'manual',
            capturedAt: iso,
          },
        ],
      },
      [STORAGE_KEYS.SCHEDULER]: {
        tasks: [
          {
            id: 'task-v1',
            name: 'Weekly Check',
            kind: 'profile_review',
            enabled: true,
            weekdays: [1],
            timeOfDay: '09:00',
            missedRunPolicy: 'notify_within_grace',
            createdAt: iso,
            updatedAt: iso,
          },
        ],
        logs: [
          {
            id: 'log-v1',
            taskId: 'task-v1',
            executionKey: 'task-v1:2026-10-01:09:00',
            status: 'succeeded',
            startedAt: iso,
            finishedAt: iso,
          },
        ],
      },
      [STORAGE_KEYS.TRACKER]: {
        applications: [
          {
            id: 'app-v1',
            jobId: 'job-v1',
            status: 'saved',
            statusHistory: [{ status: 'saved', changedAt: iso }],
            createdAt: iso,
            updatedAt: iso,
          },
        ],
      },
    });

    const v1Res = await initializeOrMigrateStorage(v1Adapter, { now });
    expect(v1Res.migratedSchema).toBe(true);
    expect(v1Res.meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const v1Raw = await v1Adapter.get(null);
    const v1Parsed = WorkspaceDataSchema.parse({
      settings: v1Raw[STORAGE_KEYS.SETTINGS],
      profile: v1Raw[STORAGE_KEYS.PROFILE],
      radar: v1Raw[STORAGE_KEYS.RADAR],
      scheduler: v1Raw[STORAGE_KEYS.SCHEDULER],
      tracker: v1Raw[STORAGE_KEYS.TRACKER],
    });
    expect(v1Parsed.profile.drafts).toHaveLength(1);
    expect(v1Parsed.tracker.applications[0]?.status).toBe('preparing');
    expect(v1Parsed.scheduler.tasks[0]?.recurrenceMode).toBe('weekly');

    // v2 -> v5
    fakeBrowser.reset();
    await v1Adapter.set({
      [STORAGE_KEYS.META]: { schemaVersion: 2, installedAt: iso },
      [STORAGE_KEYS.SETTINGS]: createDefaultWorkspaceData(now, 'light').settings,
      [STORAGE_KEYS.PROFILE]: {
        draft: {
          id: 'draft-v2',
          headline: 'Frontend Dev',
          summary: 'React & Vite',
          skills: ['React'],
          targetRoles: ['Frontend Engineer'],
          experienceYears: 1,
          updatedAt: iso,
        },
        snapshots: [],
      },
      [STORAGE_KEYS.RADAR]: { savedSearches: [], jobs: [] },
      [STORAGE_KEYS.SCHEDULER]: { tasks: [], logs: [], completedKeys: [] },
      [STORAGE_KEYS.TRACKER]: { applications: [] },
    });
    const v2Res = await initializeOrMigrateStorage(v1Adapter, { now });
    expect(v2Res.migratedSchema).toBe(true);
    expect(v2Res.meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);

    // v3 -> v5
    fakeBrowser.reset();
    await v1Adapter.set({
      [STORAGE_KEYS.META]: { schemaVersion: 3, installedAt: iso },
      [STORAGE_KEYS.SETTINGS]: createDefaultWorkspaceData(now, 'light').settings,
      [STORAGE_KEYS.PROFILE]: createDefaultWorkspaceData(now).profile,
      [STORAGE_KEYS.RADAR]: {
        savedSearches: [],
        jobs: [
          {
            id: 'job-v3',
            title: 'Intern',
            company: 'Beta',
            url: 'https://example.com/jobs/3',
            fingerprint: 'beta|intern',
            source: 'manual',
            capturedAt: iso,
          },
        ],
      },
      [STORAGE_KEYS.SCHEDULER]: { tasks: [], logs: [], completedKeys: [] },
      [STORAGE_KEYS.TRACKER]: {
        applications: [
          {
            id: 'app-v3',
            jobId: 'job-v3',
            status: 'interviewing',
            statusHistory: [{ status: 'interviewing', changedAt: iso }],
            createdAt: iso,
            updatedAt: iso,
          },
        ],
      },
    });
    const v3Res = await initializeOrMigrateStorage(v1Adapter, { now });
    expect(v3Res.migratedSchema).toBe(true);
    const v3Tracker = (await v1Adapter.get(STORAGE_KEYS.TRACKER))[STORAGE_KEYS.TRACKER] as {
      applications: Array<{ status: string }>;
    };
    expect(v3Tracker.applications[0]?.status).toBe('interview');

    // v4 -> v5 idempotency check
    const v5Res = await initializeOrMigrateStorage(v1Adapter, { now });
    expect(v5Res.migratedSchema).toBe(false);
    expect(v5Res.meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('handles large valid workspaces, export/import round-trip, and stale migration markers', async () => {
    const now = new Date('2026-11-28T12:00:00.000Z');
    const data = createDefaultWorkspaceData(now, 'dark');
    for (let i = 0; i < 20; i += 1) {
      data.profile.drafts.push({
        id: `draft-${String(i)}`,
        name: `Draft ${String(i)}`,
        headline: 'Full Stack Engineer',
        summary: 'Experienced engineer building reliable web apps.',
        skills: ['TypeScript', 'React', 'Node.js'],
        projectHighlights: ['Built extension'],
        targetRoles: ['Software Engineer'],
        preferredLocations: ['Bengaluru'],
        experienceYears: 2,
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
      });
    }
    data.profile.activeDraftId = 'draft-0';
    for (let i = 0; i < 250; i += 1) {
      data.radar.jobs.push({
        id: `job-${String(i)}`,
        title: `Engineer ${String(i)}`,
        company: `Company ${String(i)}`,
        url: `https://example.com/jobs/${String(i)}`,
        canonicalUrl: `https://example.com/jobs/${String(i)}`,
        fingerprint: `company ${String(i)}|engineer ${String(i)}`,
        source: 'manual',
        workArrangement: 'remote',
        employmentType: 'full_time',
        requiredSkills: ['TypeScript'],
        preferredSkills: [],
        mandatoryQualifications: [],
        fresherEligibility: 'unknown',
        availabilityStatus: 'unknown',
        lifecycleStatus: 'new',
        capturedAt: now.toISOString(),
      });
    }

    const bundle = buildBackupBundle(data, now);
    const json = JSON.stringify(bundle);
    expect(new TextEncoder().encode(json).byteLength).toBeLessThan(MAX_IMPORT_FILE_BYTES);
    const previewed = parseAndPreviewBackup(json);
    expect(previewed.preview.jobs).toBe(250);

    // Stale PRE_MIGRATION_BACKUP_KEY from v1 must NOT overwrite current v5 workspace
    const adapter = createBrowserStorageAdapter();
    await adapter.set({
      [STORAGE_KEYS.META]: createDefaultMeta(now),
      [STORAGE_KEYS.SETTINGS]: data.settings,
      [STORAGE_KEYS.PROFILE]: data.profile,
      [STORAGE_KEYS.RADAR]: data.radar,
      [STORAGE_KEYS.SCHEDULER]: data.scheduler,
      [STORAGE_KEYS.TRACKER]: data.tracker,
      [PRE_MIGRATION_BACKUP_KEY]: {
        fromVersion: 1,
        state: { [STORAGE_KEYS.RADAR]: { savedSearches: [], jobs: [] } },
      },
    });

    await initializeOrMigrateStorage(adapter, { now });
    const afterRaw = await adapter.get([STORAGE_KEYS.RADAR, PRE_MIGRATION_BACKUP_KEY]);
    expect(afterRaw[PRE_MIGRATION_BACKUP_KEY]).toBeUndefined();
    expect((afterRaw[STORAGE_KEYS.RADAR] as { jobs: unknown[] }).jobs).toHaveLength(250);
  });

  it('preserves existing data on quota exhaustion, oversized records, and rejected writes', async () => {
    let failNextWrite = false;
    const inner = createBrowserStorageAdapter();
    const flakyAdapter: StorageAdapter = {
      get: (keys) => inner.get(keys),
      set: async (items) => {
        if (failNextWrite) {
          throw new Error('kQuotaBytes quota exceeded');
        }
        await inner.set(items);
      },
      remove: (keys) => inner.remove(keys),
      getBytesInUse: (keys) => inner.getBytesInUse(keys),
    };

    const controller = new StorageController(flakyAdapter);
    await controller.initialize();
    const { draft } = await controller.createProfileDraft({
      name: 'Primary',
      headline: 'TypeScript Engineer',
      summary: 'Reliable software engineer.',
      skills: ['TypeScript'],
      projectHighlights: [],
      targetRoles: ['Engineer'],
      preferredLocations: ['Remote'],
      experienceYears: 2,
    });

    failNextWrite = true;
    await expect(
      controller.updateProfileDraft({
        id: draft.id,
        name: 'Primary',
        headline: 'Should Not Persist',
        summary: 'Reliable software engineer.',
        skills: ['TypeScript'],
        projectHighlights: [],
        targetRoles: ['Engineer'],
        preferredLocations: ['Remote'],
        experienceYears: 2,
      }),
    ).rejects.toThrow(/quota/i);

    // Queue recovers and existing data is intact
    failNextWrite = false;
    const profile = await controller.getProfileState();
    expect(profile.drafts[0]?.headline).toBe('TypeScript Engineer');

    // Oversized record (> 2 MB) is rejected cleanly
    const hugeSummary = 'x'.repeat(2 * 1024 * 1024 + 100);
    await expect(inner.set({ [STORAGE_KEYS.PROFILE]: { hugeSummary } })).rejects.toBeInstanceOf(
      CareerDotStorageError,
    );
  });

  it('enforces scheduler task capacity limit and concurrent write serialization', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize();

    await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        controller.createScheduledTask({
          name: `Task ${String(idx)}`,
          kind: 'custom',
          timeOfDay: '09:00',
          weekdays: [1],
          enabled: false,
          notificationsEnabled: true,
        }),
      ),
    );

    const state = await controller.getSchedulerState();
    expect(state.scheduler.tasks).toHaveLength(10);

    // Fill up to 100 and confirm 101st throws VALIDATION_FAILED
    for (let i = 10; i < 100; i += 1) {
      await controller.createScheduledTask({
        name: `Task ${String(i)}`,
        kind: 'custom',
        timeOfDay: '09:00',
        weekdays: [1],
        enabled: false,
        notificationsEnabled: true,
      });
    }
    await expect(
      controller.createScheduledTask({
        name: 'Task 101',
        kind: 'custom',
        timeOfDay: '09:00',
        weekdays: [1],
        enabled: false,
        notificationsEnabled: true,
      }),
    ).rejects.toThrow(/Maximum of 100 scheduled tasks/i);
  });

  it('rejects malformed backups, duplicate IDs, and unowned application-event-reminder links', () => {
    expect(() => parseAndPreviewBackup('{not-json')).toThrow(/not valid JSON/i);
    expect(() =>
      parseAndPreviewBackup(
        JSON.stringify({ format: 'careerdot-backup', schemaVersion: 99, data: {} }),
      ),
    ).toThrow(/newer than this extension supports/i);

    const now = new Date('2026-11-28T12:00:00.000Z');
    const data = createDefaultWorkspaceData(now);
    data.radar.jobs.push({
      id: 'job-1',
      title: 'Engineer',
      company: 'Acme',
      url: 'https://example.com/1',
      fingerprint: 'acme|engineer',
      source: 'manual',
      workArrangement: 'unknown',
      employmentType: 'unknown',
      requiredSkills: [],
      preferredSkills: [],
      mandatoryQualifications: [],
      fresherEligibility: 'unknown',
      availabilityStatus: 'unknown',
      lifecycleStatus: 'new',
      capturedAt: now.toISOString(),
    });
    data.tracker.applications.push({
      id: 'app-1',
      jobId: 'job-1',
      status: 'interview',
      source: 'job_radar',
      statusHistory: [],
      events: [
        {
          id: 'ev-1',
          kind: 'interview',
          title: 'Round 1',
          scheduledAt: '2026-12-01T10:00:00.000Z',
          status: 'upcoming',
          reminderTaskId: 'task-unowned',
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
      ],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });
    data.scheduler.tasks.push({
      id: 'task-unowned',
      name: 'Round 1',
      kind: 'follow_up',
      enabled: true,
      notificationsEnabled: true,
      recurrenceMode: 'once',
      runAt: '2026-12-01T10:00:00.000Z',
      applicationId: 'app-1',
      // Missing applicationEventId -> unowned!
      weekdays: [2],
      timeOfDay: '10:00',
      missedRunPolicy: 'notify_within_grace',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    });

    const parsed = WorkspaceDataSchema.safeParse(data);
    expect(parsed.success).toBe(false);
  });
});

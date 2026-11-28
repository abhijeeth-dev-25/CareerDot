import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  NAUKRI_PROFILE_URL,
  compareProfileDraftWithSnapshot,
  isAllowedNaukriUrl,
} from '@/src/features/profile/diff';
import { handleFiredAlarm } from '@/src/features/scheduler/executor';
import {
  buildNotificationId,
  parseNotificationTargetSection,
} from '@/src/features/scheduler/notifications';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import {
  CURRENT_SCHEMA_VERSION,
  MAX_PROFILE_SNAPSHOTS,
  ProfileDraftSchema,
  STORAGE_KEYS,
  StorageController,
  createBrowserStorageAdapter,
  initializeOrMigrateStorage,
} from '@/src/shared/storage';

const NOW = new Date(2026, 10, 28, 10, 0, 0, 0);
const RUNTIME_ID = 'careerdot-ext-id';
const BASE_URL = `chrome-extension://${RUNTIME_ID}/`;

describe('Profile Manager engine, diffing, scheduler integration, and security', () => {
  it('validates allowlisted Naukri URLs and rejects untrusted protocols/domains', () => {
    expect(isAllowedNaukriUrl(NAUKRI_PROFILE_URL)).toBe(true);
    expect(isAllowedNaukriUrl('https://naukri.com/mnjuser/profile')).toBe(true);

    expect(isAllowedNaukriUrl('http://www.naukri.com/mnjuser/profile')).toBe(false);
    expect(isAllowedNaukriUrl('https://evil-naukri.com/mnjuser/profile')).toBe(false);
    expect(isAllowedNaukriUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedNaukriUrl('not-a-url')).toBe(false);
  });

  it('validates profile field limits and rejects invalid profile data', () => {
    const valid = ProfileDraftSchema.safeParse({
      id: 'd1',
      name: 'Full-stack Developer',
      headline: 'Senior Full-stack Engineer | TypeScript, React, Node.js',
      summary: 'Building reliable local-first web applications.',
      skills: ['TypeScript', 'React'],
      projectHighlights: ['Built CareerDot'],
      targetRoles: ['Staff Engineer'],
      preferredLocations: ['Bengaluru'],
      experienceYears: 6,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
    expect(valid.success).toBe(true);

    // Over 250-char headline rejected
    const tooLong = ProfileDraftSchema.safeParse({
      id: 'd1',
      name: 'Test',
      headline: 'A'.repeat(251),
      summary: 'Summary',
      skills: [],
      projectHighlights: [],
      targetRoles: [],
      preferredLocations: [],
      experienceYears: 2,
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
    expect(tooLong.success).toBe(false);
  });

  it('supports draft CRUD, duplication, active selection, and concurrent edits', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    const { draft: d1 } = await controller.createProfileDraft(
      {
        name: 'Frontend Developer',
        headline: 'Frontend Engineer | React & TypeScript',
        summary: 'Experienced UI engineer.',
        skills: ['React', 'TypeScript'],
        projectHighlights: ['Design system'],
        targetRoles: ['Frontend Engineer'],
        preferredLocations: ['Remote'],
        experienceYears: 5,
      },
      NOW,
    );

    const { draft: d2, profile: afterDup } = await controller.duplicateProfileDraft(d1.id, NOW);
    expect(afterDup.drafts).toHaveLength(2);
    expect(afterDup.activeDraftId).toBe(d2.id);

    // Concurrent updates serialize cleanly
    await Promise.all([
      controller.updateProfileDraft(
        {
          id: d1.id,
          name: 'Frontend Renamed',
          headline: d1.headline,
          summary: d1.summary,
          skills: d1.skills,
          projectHighlights: d1.projectHighlights,
          targetRoles: d1.targetRoles,
          preferredLocations: d1.preferredLocations,
          experienceYears: 5,
        },
        NOW,
      ),
      controller.selectActiveProfileDraft(d1.id, NOW),
    ]);

    const state = await controller.getProfileState(NOW);
    expect(state.activeDraftId).toBe(d1.id);
    expect(state.drafts.find((d) => d.id === d1.id)?.name).toBe('Frontend Renamed');

    const afterDelete = await controller.deleteProfileDraft(d1.id, NOW);
    expect(afterDelete.drafts).toHaveLength(1);
    expect(afterDelete.activeDraftId).toBe(d2.id);
  });

  it('creates snapshots with retention, compares diffs, and restores locally without claiming remote update', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    const { draft } = await controller.createProfileDraft(
      {
        name: 'General Developer',
        headline: 'Software Engineer | 4 yrs | TypeScript',
        summary: 'Initial summary.',
        skills: ['TypeScript'],
        projectHighlights: [],
        targetRoles: ['Software Engineer'],
        preferredLocations: ['Bengaluru'],
        experienceYears: 4,
      },
      NOW,
    );

    const { snapshot: snap1 } = await controller.createProfileSnapshot(
      draft.id,
      'naukri_confirmed',
      'Confirmed on Naukri',
      NOW,
    );

    const { draft: updatedDraft } = await controller.updateProfileDraft(
      {
        id: draft.id,
        name: draft.name,
        headline: 'Software Engineer | 4 yrs | TypeScript, React',
        summary: 'Updated local summary.',
        skills: ['TypeScript', 'React'],
        projectHighlights: ['Built CareerDot'],
        targetRoles: ['Software Engineer'],
        preferredLocations: [],
        experienceYears: 4,
      },
      NOW,
    );

    const diffs = compareProfileDraftWithSnapshot(updatedDraft, snap1);
    expect(diffs.find((d) => d.field === 'headline')?.kind).toBe('modified');
    expect(diffs.find((d) => d.field === 'projectHighlights')?.kind).toBe('added');
    expect(diffs.find((d) => d.field === 'preferredLocations')?.kind).toBe('removed');

    // Restore snapshot -> creates new local draft, does NOT change lastConfirmedRemoteUpdateAt
    const beforeRestoreConfirmedAt = (await controller.getProfileState(NOW))
      .lastConfirmedRemoteUpdateAt;
    const { draft: restored } = await controller.restoreSnapshotToDraft(snap1.id, NOW);
    expect(restored.headline).toBe(snap1.headline);
    expect((await controller.getProfileState(NOW)).lastConfirmedRemoteUpdateAt).toBe(
      beforeRestoreConfirmedAt,
    );

    // Retention cap: 50 snapshots max
    for (let i = 0; i < MAX_PROFILE_SNAPSHOTS + 3; i += 1) {
      await controller.createProfileSnapshot(draft.id, 'manual', `Snap ${String(i)}`, NOW);
    }
    expect((await controller.getProfileState(NOW)).snapshots).toHaveLength(MAX_PROFILE_SNAPSHOTS);
  });

  it('creates one maintenance session per scheduled profile_review executionKey and routes notifications', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    const createdAt = new Date(2026, 10, 28, 9, 0, 0, 0);
    await controller.initialize('system', createdAt, true);
    vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValue();

    const { task } = await controller.createScheduledTask(
      {
        name: 'Weekly Profile Review',
        kind: 'profile_review',
        timeOfDay: '10:00',
        weekdays: [6],
        enabled: true,
        notificationsEnabled: true,
      },
      createdAt,
    );

    const fireMs = NOW.getTime();
    await handleFiredAlarm(controller, task.id, fireMs, new Date(fireMs + 500));
    // Duplicate alarm delivery
    await handleFiredAlarm(controller, task.id, fireMs, new Date(fireMs + 600));

    const profile = await controller.getProfileState(NOW);
    expect(profile.sessions).toHaveLength(1);
    const session = profile.sessions[0];
    expect(session?.status).toBe('review_pending');
    expect(profile.lastConfirmedRemoteUpdateAt).toBeUndefined();
    if (!session) {
      throw new Error('Expected maintenance session to exist.');
    }

    // No-change outcome does not mark remote update
    await controller.updateMaintenanceSession(
      session.id,
      'no_changes_required',
      [],
      'Profile already up to date',
      NOW,
    );
    expect((await controller.getProfileState(NOW)).lastConfirmedRemoteUpdateAt).toBeUndefined();

    expect(parseNotificationTargetSection(buildNotificationId('k1', 'profiles'))).toBe('profiles');
  });

  it('migrates v2 profile state to v3, cancels restored pending sessions on import, and blocks unauthorized senders', async () => {
    const adapter = createBrowserStorageAdapter();
    await adapter.set({
      [STORAGE_KEYS.META]: { schemaVersion: 2, installedAt: NOW.toISOString() },
      [STORAGE_KEYS.SETTINGS]: {
        theme: 'light',
        graceWindowMinutes: 60,
        notificationsEnabled: true,
        naukriIntegrationEnabled: false,
        updatedAt: NOW.toISOString(),
      },
      [STORAGE_KEYS.PROFILE]: {
        draft: {
          id: 'v2-draft',
          headline: 'V2 Headline',
          summary: 'V2 Summary',
          skills: ['TS'],
          targetRoles: ['Engineer'],
          experienceYears: 3,
          updatedAt: NOW.toISOString(),
        },
        snapshots: [],
      },
      [STORAGE_KEYS.RADAR]: { savedSearches: [], jobs: [] },
      [STORAGE_KEYS.SCHEDULER]: { tasks: [], logs: [], completedKeys: [] },
      [STORAGE_KEYS.TRACKER]: { applications: [] },
    });

    const migrated = await initializeOrMigrateStorage(adapter, { now: NOW });
    expect(migrated.meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);

    const controller = new StorageController(adapter);
    const profile = await controller.getProfileState(NOW);
    expect(profile.drafts).toHaveLength(1);
    expect(profile.activeDraftId).toBe('v2-draft');

    // Imported pending session must be cancelled on restore
    const exported = await controller.exportBackup(NOW);
    exported.data.profile.sessions.push({
      id: 'pending-sess',
      triggerSource: 'scheduled',
      status: 'review_pending',
      confirmedFields: [],
      createdAt: NOW.toISOString(),
      updatedAt: NOW.toISOString(),
    });
    await controller.importBackup(JSON.stringify(exported), NOW);
    expect((await controller.getProfileState(NOW)).sessions[0]?.status).toBe('cancelled');

    // Unauthorized sender rejected
    const unauth = await handleRuntimeMessage(
      { type: 'PROFILE_GET_STATE' },
      { id: RUNTIME_ID, url: 'https://www.naukri.com/mnjuser/profile' },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
      NOW,
    );
    expect(unauth).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });
  });
});

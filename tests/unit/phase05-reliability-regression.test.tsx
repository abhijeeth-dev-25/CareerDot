import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ProfilesSection } from '@/src/features/profile/ProfilesSection';
import { NAUKRI_PROFILE_URL, isAllowedNaukriUrl } from '@/src/features/profile/diff';
import { executeTaskOccurrence, handleFiredAlarm } from '@/src/features/scheduler/executor';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import {
  BACKUP_FORMAT_ID,
  MAX_MAINTENANCE_SESSIONS,
  MAX_PROFILE_DRAFTS,
  MAX_PROFILE_SNAPSHOTS,
  StorageController,
  createBrowserStorageAdapter,
} from '@/src/shared/storage';

const NOW = new Date(2026, 10, 28, 10, 0, 0, 0);
const RUNTIME_ID = 'careerdot-phase05-test';
const BASE_URL = `chrome-extension://${RUNTIME_ID}/`;

function wireRuntimeMock(controller: StorageController) {
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation((msg: unknown) => {
    return handleRuntimeMessage(
      msg,
      { id: RUNTIME_ID, url: `${BASE_URL}dashboard.html` },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
    ) as never;
  });
}

async function createSampleDraft(controller: StorageController, name: string, headline: string) {
  return controller.createProfileDraft(
    {
      name,
      headline,
      summary: `${name} summary content.`,
      skills: ['TypeScript', 'React'],
      projectHighlights: ['Built CareerDot'],
      targetRoles: ['Full-stack Engineer'],
      preferredLocations: ['Bengaluru'],
      experienceYears: 4,
      resumeReference: 'Resume_v1.pdf',
    },
    NOW,
  );
}

describe('Phase 05 Reliability & Security Regression Suite', () => {
  it('blocks obsolete execution claims from creating maintenance sessions after reset, import, deletion, revision, or epoch change', async () => {
    const adapter = createBrowserStorageAdapter();
    const controller = new StorageController(adapter);
    await controller.initialize('system', NOW, true);
    await createSampleDraft(controller, 'Primary', 'Initial Headline');

    const { task } = await controller.createScheduledTask(
      {
        name: 'Profile Review',
        kind: 'profile_review',
        timeOfDay: '10:00',
        weekdays: [6],
        enabled: true,
        notificationsEnabled: false,
      },
      NOW,
    );

    const claim = await controller.claimTaskExecution(
      task.id,
      `${task.id}:test-1`,
      'scheduled',
      NOW,
      NOW,
    );
    expect(claim.claimed).toBe(true);
    if (!claim.claimed) throw new Error('Expected claim');

    // 1. Schedule revision change invalidates claim
    await controller.updateScheduledTask(
      {
        id: task.id,
        name: 'Profile Review Revised',
        kind: 'profile_review',
        timeOfDay: '11:00',
        weekdays: [6],
        enabled: true,
        notificationsEnabled: false,
      },
      NOW,
    );
    const revRes = await controller.startMaintenanceSession(
      undefined,
      'scheduled',
      `${task.id}:test-1`,
      NOW,
      {
        taskId: task.id,
        workspaceEpoch: claim.workspaceEpoch,
        scheduleRevision: claim.scheduleRevision,
      },
    );
    expect(revRes.created).toBe(false);
    expect(revRes.skippedReason).toBe('stale_claim');
    expect((await controller.getProfileState(NOW)).sessions).toHaveLength(0);

    // 2. Schedule deletion invalidates claim
    const claim2 = await controller.claimTaskExecution(
      task.id,
      `${task.id}:test-2`,
      'scheduled',
      new Date(NOW.getTime() + 3600_000),
      new Date(NOW.getTime() + 3600_000),
    );
    expect(claim2.claimed).toBe(true);
    if (!claim2.claimed) throw new Error('Expected claim2');
    await controller.deleteScheduledTask(task.id, NOW);

    const delRes = await controller.startMaintenanceSession(
      undefined,
      'scheduled',
      `${task.id}:test-2`,
      NOW,
      {
        taskId: task.id,
        workspaceEpoch: claim2.workspaceEpoch,
        scheduleRevision: claim2.scheduleRevision,
      },
    );
    expect(delRes.created).toBe(false);
    expect(delRes.skippedReason).toBe('stale_claim');

    // 3. Workspace reset & backup import & epoch change invalidate claim
    const { task: task3 } = await controller.createScheduledTask(
      {
        name: 'Profile Review 3',
        kind: 'profile_review',
        timeOfDay: '10:00',
        weekdays: [6],
        enabled: true,
        notificationsEnabled: false,
      },
      NOW,
    );
    const claim3 = await controller.claimTaskExecution(
      task3.id,
      `${task3.id}:test-3`,
      'scheduled',
      NOW,
      NOW,
    );
    expect(claim3.claimed).toBe(true);
    if (!claim3.claimed) throw new Error('Expected claim3');

    const backupJson = JSON.stringify(await controller.exportBackup(NOW));
    await controller.resetWorkspace(NOW);
    const resetRes = await controller.startMaintenanceSession(
      undefined,
      'scheduled',
      `${task3.id}:test-3`,
      NOW,
      {
        taskId: task3.id,
        workspaceEpoch: claim3.workspaceEpoch,
        scheduleRevision: claim3.scheduleRevision,
      },
    );
    expect(resetRes.skippedReason).toBe('stale_claim');
    expect((await controller.getProfileState(NOW)).sessions).toHaveLength(0);

    await controller.importBackup(backupJson, NOW);
    const importRes = await controller.startMaintenanceSession(
      undefined,
      'scheduled',
      `${task3.id}:test-3`,
      NOW,
      {
        taskId: task3.id,
        workspaceEpoch: claim3.workspaceEpoch,
        scheduleRevision: claim3.scheduleRevision,
      },
    );
    expect(importRes.skippedReason).toBe('stale_claim');

    // 4. Direct executor integration: in-flight reset prevents session & notification
    const { task: task4 } = await controller.createScheduledTask(
      {
        name: 'Profile Review 4',
        kind: 'profile_review',
        timeOfDay: '10:00',
        weekdays: [6],
        enabled: true,
        notificationsEnabled: false,
      },
      NOW,
    );
    const origStart = controller.startMaintenanceSession.bind(controller);
    vi.spyOn(controller, 'startMaintenanceSession').mockImplementationOnce(async (...args) => {
      await controller.resetWorkspace(NOW);
      return origStart(...args);
    });
    const execRes = await executeTaskOccurrence(
      controller,
      task4.id,
      `${task4.id}:inflight`,
      'scheduled',
      NOW,
      NOW,
    );
    expect(execRes.executed).toBe(false);
    expect(execRes.reason).toBe('stale_claim');
    expect((await controller.getProfileState(NOW)).sessions).toHaveLength(0);
  });

  it('freezes preparedDraft in maintenance session, supports partial field confirmation without leaking unconfirmed fields, and prevents duplicate confirmation/invalid transitions', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    const { draft } = await createSampleDraft(controller, 'Main', 'Headline v1');
    // Baseline confirmed snapshot
    await controller.createProfileSnapshot(draft.id, 'naukri_confirmed', 'Initial baseline', NOW);

    // Update draft to v2 and start maintenance
    await controller.updateProfileDraft(
      {
        id: draft.id,
        name: draft.name,
        headline: 'Headline v2',
        summary: 'Summary v2 (not yet updated on Naukri)',
        skills: ['TypeScript', 'React', 'Node.js'],
        projectHighlights: draft.projectHighlights,
        targetRoles: draft.targetRoles,
        preferredLocations: draft.preferredLocations,
        experienceYears: 5,
        resumeReference: 'Resume_v2.pdf',
      },
      NOW,
    );

    const { session } = await controller.startMaintenanceSession(
      draft.id,
      'manual',
      undefined,
      NOW,
    );
    expect(session).not.toBeNull();
    if (!session) throw new Error('Expected session');
    expect(session.preparedDraft?.headline).toBe('Headline v2');

    // Edit draft AFTER starting maintenance to v3 -> session preparedDraft must remain v2!
    await controller.updateProfileDraft(
      {
        id: draft.id,
        name: draft.name,
        headline: 'Headline v3 (edited after start)',
        summary: 'Summary v3',
        skills: ['Go'],
        projectHighlights: [],
        targetRoles: ['Backend'],
        preferredLocations: ['Remote'],
        experienceYears: 6,
      },
      NOW,
    );

    // Confirm ONLY 'headline' (partial confirmation)
    const tConfirm = new Date(NOW.getTime() + 60_000);
    const { profile: afterConfirm } = await controller.updateMaintenanceSession(
      session.id,
      'confirmed_complete',
      ['headline'],
      'Updated headline only',
      tConfirm,
    );

    const latestSnap = afterConfirm.snapshots.at(-1);
    expect(latestSnap?.source).toBe('naukri_confirmed');
    expect(latestSnap?.headline).toBe('Headline v2'); // frozen from v2, NOT v3!
    expect(latestSnap?.summary).toBe('Main summary content.'); // preserved from baseline, NOT v2/v3!
    expect(latestSnap?.skills).toEqual(['TypeScript', 'React']); // unconfirmed skills NOT overwritten
    expect(latestSnap?.changedFields).toEqual(['headline']);
    expect(afterConfirm.lastConfirmedRemoteUpdateAt).toBe(tConfirm.toISOString());

    // Duplicate confirmation / invalid transitions rejected
    await expect(
      controller.updateMaintenanceSession(
        session.id,
        'confirmed_complete',
        ['headline'],
        'Duplicate',
        new Date(tConfirm.getTime() + 5000),
      ),
    ).rejects.toThrow(/Invalid maintenance session transition/i);

    await expect(
      controller.updateMaintenanceSession(session.id, 'cancelled', [], undefined, tConfirm),
    ).rejects.toThrow(/Invalid maintenance session transition/i);

    expect((await controller.getProfileState(NOW)).snapshots).toHaveLength(2);
    expect((await controller.getProfileState(NOW)).lastConfirmedRemoteUpdateAt).toBe(
      tConfirm.toISOString(),
    );
  });

  it('leaves unconfirmed fields undefined (unknown) when confirming partially with no prior confirmed baseline', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    const { draft } = await createSampleDraft(controller, 'First Draft', 'MERN Stack Developer');
    const { session } = await controller.startMaintenanceSession(
      draft.id,
      'manual',
      undefined,
      NOW,
    );
    expect(session).not.toBeNull();
    if (!session) throw new Error('Expected session');

    const { profile } = await controller.updateMaintenanceSession(
      session.id,
      'confirmed_complete',
      ['headline'],
      'Confirmed headline only on first update',
      NOW,
    );

    const snap = profile.snapshots[0];
    expect(snap?.source).toBe('naukri_confirmed');
    expect(snap?.headline).toBe('MERN Stack Developer');
    expect(snap?.summary).toBeUndefined();
    expect(snap?.skills).toBeUndefined();
    expect(snap?.experienceYears).toBeUndefined();
    expect(snap?.changedFields).toEqual(['headline']);
  });

  it('leaves unconfirmed fields undefined (unknown) when confirming partially with no prior confirmed baseline', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    const { draft } = await createSampleDraft(controller, 'First Draft', 'MERN Stack Developer');
    const { session } = await controller.startMaintenanceSession(
      draft.id,
      'manual',
      undefined,
      NOW,
    );
    expect(session).not.toBeNull();
    if (!session) throw new Error('Expected session');

    const { profile } = await controller.updateMaintenanceSession(
      session.id,
      'confirmed_complete',
      ['headline'],
      'Confirmed headline only on first update',
      NOW,
    );

    const snap = profile.snapshots[0];
    expect(snap?.source).toBe('naukri_confirmed');
    expect(snap?.headline).toBe('MERN Stack Developer');
    expect(snap?.summary).toBeUndefined();
    expect(snap?.skills).toBeUndefined();
    expect(snap?.experienceYears).toBeUndefined();
    expect(snap?.changedFields).toEqual(['headline']);
  });

  it('preserves historical snapshots & pending session content when referenced draft is deleted, and blocks restore at max draft count', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    const { draft: d1 } = await createSampleDraft(controller, 'Draft 1', 'D1 Headline');
    const { draft: d2 } = await createSampleDraft(controller, 'Draft 2', 'D2 Headline');
    await controller.selectActiveProfileDraft(d1.id, NOW);
    const { snapshot } = await controller.createProfileSnapshot(d1.id, 'manual', 'Snap', NOW);
    const { session } = await controller.startMaintenanceSession(d1.id, 'manual', undefined, NOW);
    expect(session).not.toBeNull();
    if (!session) throw new Error('Expected session');

    // Delete active draft d1 -> activeDraftId switches to d2, snapshot & session remain intact
    const afterDelete = await controller.deleteProfileDraft(d1.id, NOW);
    expect(afterDelete.activeDraftId).toBe(d2.id);
    expect(afterDelete.snapshots).toHaveLength(1);
    expect(afterDelete.sessions[0]?.preparedDraft?.headline).toBe('D1 Headline');

    // Confirming session after draft deletion still creates snapshot from preparedDraft
    const { profile: confirmedAfterDelete } = await controller.updateMaintenanceSession(
      session.id,
      'confirmed_complete',
      ['headline'],
      'Confirmed after delete',
      NOW,
    );
    expect(confirmedAfterDelete.snapshots).toHaveLength(2);

    // Reach MAX_PROFILE_DRAFTS (20) and verify restoreSnapshotToDraft fails cleanly without discarding drafts
    for (let i = 1; i < MAX_PROFILE_DRAFTS; i += 1) {
      await createSampleDraft(controller, `Draft ${String(i + 1)}`, `Headline ${String(i + 1)}`);
    }
    expect((await controller.getProfileState(NOW)).drafts).toHaveLength(MAX_PROFILE_DRAFTS);
    await expect(controller.restoreSnapshotToDraft(snapshot.id, NOW)).rejects.toThrow(
      /Maximum of 20 profile drafts reached/i,
    );
    expect((await controller.getProfileState(NOW)).drafts).toHaveLength(MAX_PROFILE_DRAFTS);
  });

  it('consolidates duplicate pending reviews while preserving execution logs, handles missing active draft, and protects pending sessions from retention eviction', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    const t0 = new Date(2026, 10, 28, 9, 0, 0, 0);
    await controller.initialize('system', t0, true);
    vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValue();

    const { task } = await controller.createScheduledTask(
      {
        name: 'Daily Profile Review',
        kind: 'profile_review',
        timeOfDay: '10:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: false,
      },
      t0,
    );

    // 1. Scheduled review when NO draft exists -> creates draftless review_pending session, cannot confirm_complete
    const day1 = new Date(2026, 10, 28, 10, 0, 0, 0);
    await handleFiredAlarm(controller, task.id, day1.getTime(), new Date(day1.getTime() + 100));
    const state1 = await controller.getProfileState(day1);
    expect(state1.sessions).toHaveLength(1);
    const pendingSession = state1.sessions[0];
    expect(pendingSession?.status).toBe('review_pending');
    if (pendingSession) {
      await expect(
        controller.updateMaintenanceSession(
          pendingSession.id,
          'confirmed_complete',
          ['headline'],
          undefined,
          day1,
        ),
      ).rejects.toThrow(/without a prepared profile draft/i);
    }

    // 2. Repeated scheduled review before completion consolidates into single pending session, but logs both runs
    const day2 = new Date(2026, 10, 29, 10, 0, 0, 0);
    await handleFiredAlarm(controller, task.id, day2.getTime(), new Date(day2.getTime() + 100));
    const state2 = await controller.getProfileState(day2);
    expect(state2.sessions).toHaveLength(1);
    const schedState = await controller.getSchedulerState(day2);
    expect(schedState.scheduler.logs).toHaveLength(2);

    // 3. Retention limit (100) preserves pending session while evicting oldest terminal sessions
    if (pendingSession) {
      for (let i = 0; i < MAX_MAINTENANCE_SESSIONS + 5; i += 1) {
        const { draft } = await createSampleDraft(controller, `D${String(i)}`, `H${String(i)}`);
        const { session: s } = await controller.startMaintenanceSession(
          draft.id,
          'manual',
          undefined,
          day2,
        );
        if (s) {
          await controller.updateMaintenanceSession(
            s.id,
            'no_changes_required',
            [],
            undefined,
            day2,
          );
        }
        await controller.deleteProfileDraft(draft.id, day2);
      }
      const stateAfterRetention = await controller.getProfileState(day2);
      expect(stateAfterRetention.sessions).toHaveLength(MAX_MAINTENANCE_SESSIONS);
      expect(stateAfterRetention.sessions.some((s) => s.id === pendingSession.id)).toBe(true);
    }
  });

  it('migrates v1/v2 backups to v3, cancels restored ready_for_review sessions, and enforces strict Naukri URL security', async () => {
    // URL security checks
    expect(isAllowedNaukriUrl(NAUKRI_PROFILE_URL)).toBe(true);
    expect(isAllowedNaukriUrl('https://user:pass@www.naukri.com/mnjuser/profile')).toBe(false);
    expect(isAllowedNaukriUrl('https://www.naukri.com:8443/mnjuser/profile')).toBe(false);
    expect(isAllowedNaukriUrl('https://www.naukri.com/logout')).toBe(false);
    expect(
      isAllowedNaukriUrl('https://www.naukri.com/mnjuser/profile?redirect=https://evil.com'),
    ).toBe(false);

    // v1 -> v3 backup import with ready_for_review / v1 scheduler fields
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    const v1Backup = JSON.stringify({
      format: BACKUP_FORMAT_ID,
      schemaVersion: 1,
      exportedAt: NOW.toISOString(),
      data: {
        settings: {
          theme: 'dark',
          graceWindowMinutes: 60,
          notificationsEnabled: true,
          naukriIntegrationEnabled: true,
          updatedAt: NOW.toISOString(),
        },
        profile: {
          draft: {
            id: 'legacy-v1-draft',
            headline: 'Legacy V1 Headline',
            summary: 'Legacy V1 Summary',
            skills: ['JavaScript'],
            targetRoles: ['Developer'],
            experienceYears: 2,
            updatedAt: NOW.toISOString(),
          },
          snapshots: [
            {
              id: 'legacy-snap-1',
              headline: 'Legacy V1 Headline',
              summary: 'Legacy V1 Summary',
              skills: ['JavaScript'],
              targetRoles: ['Developer'],
              experienceYears: 2,
              source: 'naukri',
              createdAt: NOW.toISOString(),
            },
          ],
        },
        radar: { savedSearches: [], jobs: [] },
        scheduler: { tasks: [], logs: [], completedKeys: [] },
        tracker: { applications: [] },
      },
    });

    const imported = await controller.importBackup(v1Backup, NOW);
    expect(imported.settings.naukriIntegrationEnabled).toBe(false);
    const state = await controller.getProfileState(NOW);
    expect(state.drafts).toHaveLength(1);
    expect(state.snapshots[0]?.source).toBe('naukri_confirmed');

    // v3 round-trip cancels ready_for_review sessions on import
    const { session } = await controller.startMaintenanceSession(
      state.drafts[0]?.id,
      'manual',
      undefined,
      NOW,
    );
    expect(session?.status).toBe('ready_for_review');
    const v3Export = JSON.stringify(await controller.exportBackup(NOW));
    await controller.importBackup(v3Export, NOW);
    const reimported = await controller.getProfileState(NOW);
    expect(reimported.sessions[0]?.status).toBe('cancelled');
    expect(reimported.sessions[0]?.completedAt).toBeDefined();

    // Snapshot retention cap check
    expect(MAX_PROFILE_SNAPSHOTS).toBe(50);
  });

  it('shows unsaved edit indicator, guards draft switching against unsaved edits, and handles restore errors in ProfilesSection', async () => {
    const user = userEvent.setup();
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    wireRuntimeMock(controller);

    const { draft: d1 } = await createSampleDraft(controller, 'Draft Alpha', 'Alpha Headline');
    await createSampleDraft(controller, 'Draft Beta', 'Beta Headline');
    await controller.selectActiveProfileDraft(d1.id, NOW);
    await controller.createProfileSnapshot(d1.id, 'manual', 'Snap', NOW);

    let profile = await controller.getProfileState(NOW);
    const handleChanged = async () => {
      profile = await controller.getProfileState(NOW);
      rerender(
        <ProfilesSection
          loading={false}
          profile={profile}
          tasks={[]}
          onChanged={handleChanged}
          onOpenScheduler={vi.fn()}
        />,
      );
    };

    const { rerender } = render(
      <ProfilesSection
        loading={false}
        profile={profile}
        tasks={[]}
        onChanged={handleChanged}
        onOpenScheduler={vi.fn()}
      />,
    );

    expect(screen.getByText('Saved locally')).toBeInTheDocument();

    // Edit headline -> shows Unsaved local edits
    const headlineInput = screen.getByLabelText('Resume Headline');
    await user.type(headlineInput, ' Edited');
    expect(screen.getByText('Unsaved local edits')).toBeInTheDocument();

    // Switching drafts prompts discard confirmation
    await user.click(screen.getByRole('button', { name: /^Draft Beta/i }));
    expect(screen.getByText('Discard Unsaved Draft Changes?')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Discard & Switch/i }));
    await waitFor(() => {
      expect(screen.getByLabelText('Resume Headline')).toHaveValue('Beta Headline');
    });

    // Restore failure when max drafts reached shows error feedback (not false success)
    for (let i = 2; i < MAX_PROFILE_DRAFTS; i += 1) {
      await createSampleDraft(controller, `Extra ${String(i)}`, `H ${String(i)}`);
    }
    await handleChanged();
    await user.click(screen.getByRole('radio', { name: 'Snapshots & Diff' }));
    await user.click(screen.getByRole('button', { name: /Restore to Local Draft/i }));
    await user.click(screen.getByRole('button', { name: 'Restore Locally' }));

    await waitFor(() => {
      expect(screen.getByTestId('profile-feedback')).toHaveTextContent(
        /Maximum of 20 profile drafts reached/i,
      );
    });
  });
});

import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  computeApplicationStats,
  exportApplicationsCsv,
  sanitizeCsvCell,
} from '@/src/features/applications/stats';
import { executeTaskOccurrence, handleFiredAlarm } from '@/src/features/scheduler/executor';
import { computeNextOccurrence } from '@/src/features/scheduler/recurrence';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import {
  BACKUP_FORMAT_ID,
  CURRENT_SCHEMA_VERSION,
  StorageController,
  createBrowserStorageAdapter,
} from '@/src/shared/storage';

const NOW = new Date(2026, 10, 28, 10, 0, 0, 0);
const RUNTIME_ID = 'careerdot-phase07-test';
const BASE_URL = `chrome-extension://${RUNTIME_ID}/`;

async function seedJob(controller: StorageController, title = 'MERN Developer', company = 'Acme') {
  const { job } = await controller.createJobOpportunity(
    {
      title,
      company,
      url: `https://www.naukri.com/${title.toLowerCase().replace(/\s+/g, '-')}-${String(Math.floor(Math.random() * 900000 + 100000))}`,
      location: 'Hyderabad',
    },
    {},
    NOW,
  );
  return job;
}

describe('Phase 07 Application Tracker Engine, Reminders, Stats & Security', () => {
  it('clears explicitly emptied application fields while preserving omitted fields', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const job = await seedJob(controller, 'Clear Fields Role');
    const { application } = await controller.createApplication(
      {
        jobId: job.id,
        notes: 'Original notes',
        nextAction: 'Follow up',
        resumeReference: 'resume.pdf',
        followUpDate: new Date(NOW.getTime() + 3600_000).toISOString(),
      },
      {},
      NOW,
    );
    const { application: updated } = await controller.updateApplication(
      { id: application.id, notes: '', nextAction: '', followUpDate: '' },
      NOW,
    );
    expect(updated.notes).toBeUndefined();
    expect(updated.nextAction).toBeUndefined();
    expect(updated.followUpDate).toBeUndefined();
    expect(updated.resumeReference).toBe('resume.pdf');
    await controller.updateApplication({ id: application.id, resumeReference: '' }, NOW);
    const stored = (await controller.getTrackerState(NOW)).applications[0];
    expect(stored?.resumeReference).toBeUndefined();
    expect(stored?.notes).toBeUndefined();
  });

  it('supports application lifecycle, duplicate prevention, repeated status guard, skipping/reopening, and protected job deletion', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const job = await seedJob(controller);

    // Missing job reference rejected
    await expect(controller.createApplication({ jobId: 'missing-job' }, {}, NOW)).rejects.toThrow(
      /does not exist/i,
    );

    // Create preparing application
    const { application: app } = await controller.createApplication(
      { jobId: job.id, status: 'preparing', source: 'job_radar' },
      {},
      NOW,
    );
    expect(app.appliedAt).toBeUndefined();
    expect(app.statusHistory).toHaveLength(1);

    // Duplicate prevention
    await expect(controller.createApplication({ jobId: job.id }, {}, NOW)).rejects.toThrow(
      /already exists/i,
    );

    // Explicit second attempt allowed
    const { application: app2 } = await controller.createApplication(
      { jobId: job.id, status: 'applied' },
      { allowDuplicateAttempt: true },
      NOW,
    );
    expect(app2.appliedAt).toBeDefined();

    // Protected job deletion while referenced
    await expect(controller.deleteJobOpportunity(job.id, NOW)).rejects.toThrow(
      /referenced by an application/i,
    );

    // Status skip (preparing -> interview) sets appliedAt; repeated same status does NOT duplicate history
    const t1 = new Date(NOW.getTime() + 60_000);
    const { application: moved } = await controller.updateApplication(
      { id: app.id, status: 'interview', statusNote: 'Direct technical round' },
      t1,
    );
    expect(moved.appliedAt).toBe(t1.toISOString());
    expect(moved.statusHistory).toHaveLength(2);

    const { application: repeated } = await controller.updateApplication(
      { id: app.id, status: 'interview', nextAction: 'Review React hooks' },
      new Date(t1.getTime() + 5000),
    );
    expect(repeated.statusHistory).toHaveLength(2);

    // Reopen closed application (rejected -> interview)
    await controller.updateApplication({ id: app.id, status: 'rejected' }, t1);
    const { application: reopened } = await controller.updateApplication(
      { id: app.id, status: 'interview', statusNote: 'Reconsidered for another team' },
      t1,
    );
    expect(reopened.status).toBe('interview');

    // Timeline note
    const { application: withNote } = await controller.addApplicationTimelineNote(
      app.id,
      'recruiter_response',
      'HR confirmed Friday slot',
      t1,
    );
    expect(withNote.statusHistory.at(-1)?.eventKind).toBe('recruiter_response');

    // Concurrent updates serialize cleanly
    await Promise.all([
      controller.updateApplication({ id: app.id, notes: 'Updated notes' }, t1),
      controller.updateApplication({ id: app2.id, nextAction: 'Follow up Monday' }, t1),
    ]);
    const tracker = await controller.getTrackerState(t1);
    expect(tracker.applications.find((a) => a.id === app.id)?.notes).toBe('Updated notes');
    expect(tracker.applications.find((a) => a.id === app2.id)?.nextAction).toBe('Follow up Monday');
  });

  it('schedules one-time interview/follow-up reminders, handles edit/cancel/delete/in-flight reset, and never repeats', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValue();

    const job = await seedJob(controller, 'Frontend Engineer', 'StartupHyd');
    const { application: app } = await controller.createApplication(
      { jobId: job.id, status: 'applied' },
      {},
      NOW,
    );

    const interviewAt = new Date(NOW.getTime() + 3600_000);
    const { event, tracker } = await controller.addApplicationEvent(
      {
        applicationId: app.id,
        kind: 'interview',
        title: 'Technical Round 1',
        scheduledAt: interviewAt.toISOString(),
        meetingUrl: 'https://meet.google.com/abc-defg-hij',
        createReminder: true,
      },
      NOW,
    );
    expect(event.reminderTaskId).toBeDefined();
    expect(tracker.applications[0]?.events).toHaveLength(1);

    const sched1 = await controller.getSchedulerState(NOW);
    const task = sched1.scheduler.tasks.find((t) => t.id === event.reminderTaskId);
    if (!task) throw new Error('Expected task');
    expect(task.recurrenceMode).toBe('once');
    expect(computeNextOccurrence(task, NOW)?.getTime()).toBe(interviewAt.getTime());

    // Edit event reschedules reminder & bumps scheduleRevision
    const newAt = new Date(NOW.getTime() + 7200_000);
    await controller.updateApplicationEvent(
      {
        applicationId: app.id,
        eventId: event.id,
        scheduledAt: newAt.toISOString(),
      },
      NOW,
    );
    const schedAfterEdit = await controller.getSchedulerState(NOW);
    const revisedTask = schedAfterEdit.scheduler.tasks.find((t) => t.id === task.id);
    if (!revisedTask) throw new Error('Expected revisedTask');
    expect(revisedTask.scheduleRevision).toBe(2);

    // Fire one-time alarm -> succeeds once and auto-disables so it never repeats
    await handleFiredAlarm(
      controller,
      revisedTask.id,
      newAt.getTime(),
      new Date(newAt.getTime() + 500),
    );
    const schedAfterFire = await controller.getSchedulerState(newAt);
    const firedTask = schedAfterFire.scheduler.tasks.find((t) => t.id === revisedTask.id);
    if (!firedTask) throw new Error('Expected firedTask');
    expect(firedTask.enabled).toBe(false);
    expect(computeNextOccurrence(firedTask, newAt)).toBeNull();

    // Duplicate alarm delivery rejected
    const dupRes = await handleFiredAlarm(
      controller,
      firedTask.id,
      newAt.getTime(),
      new Date(newAt.getTime() + 600),
    );
    expect(dupRes.executed).toBe(false);

    // Cancel event disables linked reminder; delete application removes linked reminders
    const followUpAt = new Date(NOW.getTime() + 10_800_000);
    const { event: fuEvent } = await controller.addApplicationEvent(
      {
        applicationId: app.id,
        kind: 'follow_up',
        title: 'Follow up HR',
        scheduledAt: followUpAt.toISOString(),
        createReminder: true,
      },
      NOW,
    );
    await controller.updateApplicationEvent(
      { applicationId: app.id, eventId: fuEvent.id, status: 'cancelled' },
      NOW,
    );
    if (!fuEvent.reminderTaskId) throw new Error('Expected fuEvent.reminderTaskId');
    // Firing cancelled event reminder is rejected as stale/disabled
    const cancelFire = await executeTaskOccurrence(
      controller,
      fuEvent.reminderTaskId,
      `${fuEvent.reminderTaskId}:manual-check`,
      'manual',
      followUpAt,
      followUpAt,
    );
    expect(cancelFire.executed).toBe(false);
    expect(cancelFire.reason).toBe('stale_claim');

    // Delete application removes linked reminder tasks
    await controller.deleteApplication(app.id, NOW);
    const schedAfterDel = await controller.getSchedulerState(NOW);
    expect(schedAfterDel.scheduler.tasks.some((t) => t.applicationId === app.id)).toBe(false);
  });

  it('computes accurate statistics, neutralizes CSV formula injection, migrates v4->v5, and enforces runtime security', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const j1 = await seedJob(controller, '=cmd|"/C calc"!A0', '+EvilCorp');
    const j2 = await seedJob(controller, 'React Intern', 'GoodCo');

    await controller.createApplication({ jobId: j1.id, status: 'preparing' }, {}, NOW);
    const { application: a2 } = await controller.createApplication(
      { jobId: j2.id, status: 'applied', notes: '@SUM(1,2)' },
      {},
      NOW,
    );
    await controller.addApplicationEvent(
      {
        applicationId: a2.id,
        kind: 'interview',
        title: 'Round 1',
        scheduledAt: new Date(NOW.getTime() + 3600_000).toISOString(),
        createReminder: true,
      },
      NOW,
    );
    await controller.addApplicationEvent(
      {
        applicationId: a2.id,
        kind: 'follow_up',
        title: 'Overdue Ping',
        scheduledAt: new Date(NOW.getTime() - 3600_000).toISOString(),
        createReminder: false,
      },
      NOW,
    );

    const tracker = await controller.getTrackerState(NOW);
    const radar = await controller.getRadarState(NOW);
    const stats = computeApplicationStats(tracker.applications, radar.jobs, NOW);
    expect(stats.total).toBe(2);
    expect(stats.active).toBe(2);
    expect(stats.submitted).toBe(1); // preparing NOT counted as submitted
    expect(stats.upcomingInterviews).toBe(1);
    expect(stats.dueFollowUps).toBe(1);
    expect(stats.actionableEvents[0]?.overdue).toBe(true);

    // CSV formula injection neutralization
    expect(sanitizeCsvCell('=1+1')).toBe('"\'=1+1"');
    expect(sanitizeCsvCell('+cmd')).toBe('"\'+cmd"');
    expect(sanitizeCsvCell('-cmd')).toBe('"\'-cmd"');
    expect(sanitizeCsvCell('@SUM(A1)')).toBe('"\'@SUM(A1)"');
    const csv = exportApplicationsCsv(tracker.applications, radar.jobs);
    expect(csv).toContain('"\'=cmd|""/C calc""!A0"');
    expect(csv).toContain('"\'+EvilCorp"');

    // v4 -> v5 backup migration & disabled imported reminders
    const v4Backup = JSON.stringify({
      format: BACKUP_FORMAT_ID,
      schemaVersion: 4,
      exportedAt: NOW.toISOString(),
      data: {
        settings: {
          theme: 'system',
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
              id: 'j-v4',
              title: 'V4 Role',
              company: 'V4 Co',
              url: 'https://www.naukri.com/v4-111111',
              fingerprint: 'v4 co::v4 role::',
              source: 'naukri',
              capturedAt: NOW.toISOString(),
            },
          ],
          searchReviews: [],
        },
        scheduler: { tasks: [], logs: [], completedKeys: [] },
        tracker: {
          applications: [
            {
              id: 'app-v4',
              jobId: 'j-v4',
              status: 'saved',
              statusHistory: [{ status: 'saved', changedAt: NOW.toISOString() }],
              createdAt: NOW.toISOString(),
              updatedAt: NOW.toISOString(),
            },
          ],
        },
      },
    });
    await controller.importBackup(v4Backup, NOW);
    const migratedTracker = await controller.getTrackerState(NOW);
    expect(migratedTracker.applications[0]?.status).toBe('preparing');

    const v5Export = await controller.exportBackup(NOW);
    expect(v5Export.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);

    // Unauthorized sender & unsafe URLs rejected
    const unauth = await handleRuntimeMessage(
      { type: 'APPLICATION_GET_STATE' },
      { id: 'other-ext', url: 'https://evil.com' },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
    );
    expect(unauth).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });

    const unsafeUrlRes = await handleRuntimeMessage(
      {
        type: 'APPLICATION_ADD_EVENT',
        payload: {
          applicationId: 'app-v4',
          kind: 'interview',
          title: 'Bad Meet',
          scheduledAt: NOW.toISOString(),
          meetingUrl: 'javascript:alert(1)',
        },
      },
      { id: RUNTIME_ID, url: `${BASE_URL}dashboard.html` },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
    );
    expect(unsafeUrlRes).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
  });
});

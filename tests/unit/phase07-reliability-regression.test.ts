import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  computeApplicationStats,
  exportApplicationsCsv,
  sanitizeCsvCell,
} from '@/src/features/applications/stats';
import {
  executeTaskOccurrence,
  handleFiredAlarm,
  recoverAndReconcileScheduler,
} from '@/src/features/scheduler/executor';
import {
  BACKUP_FORMAT_ID,
  CURRENT_SCHEMA_VERSION,
  StorageController,
  WorkspaceDataSchema,
  createBrowserStorageAdapter,
} from '@/src/shared/storage';

const NOW = new Date(2026, 10, 28, 10, 0, 0, 0);

async function seedJob(controller: StorageController, title = 'React Dev', company = 'HydTech') {
  const { job } = await controller.createJobOpportunity(
    {
      title,
      company,
      url: `https://www.naukri.com/${title.toLowerCase().replace(/\s+/g, '-')}-${String(Math.floor(Math.random() * 900000 + 100000))}`,
    },
    {},
    NOW,
  );
  return job;
}

describe('Phase 07 Independent Application Tracker Reliability Regression Suite', () => {
  it('preserves a custom reminder time when editing only an event title', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const job = await seedJob(controller, 'Custom Reminder Role');
    const { application } = await controller.createApplication(
      { jobId: job.id, status: 'applied' },
      {},
      NOW,
    );
    const scheduledAt = new Date(NOW.getTime() + 3600_000).toISOString();
    const reminderAt = new Date(NOW.getTime() + 1800_000).toISOString();
    const { event } = await controller.addApplicationEvent(
      {
        applicationId: application.id,
        kind: 'interview',
        title: 'Original interview',
        scheduledAt,
        createReminder: true,
        reminderAt,
      },
      NOW,
    );
    await controller.updateApplicationEvent(
      { applicationId: application.id, eventId: event.id, title: 'Updated interview' },
      NOW,
    );
    const task = (await controller.getSchedulerState(NOW)).scheduler.tasks.find(
      (item) => item.id === event.reminderTaskId,
    );
    expect(task?.name).toBe('Updated interview');
    expect(task?.runAt).toBe(reminderAt);
    expect(task?.scheduleRevision).toBe(1);
    const rescheduledAt = new Date(NOW.getTime() + 7200_000).toISOString();
    await controller.updateApplicationEvent(
      { applicationId: application.id, eventId: event.id, scheduledAt: rescheduledAt },
      NOW,
    );
    const rescheduled = (await controller.getSchedulerState(NOW)).scheduler.tasks.find(
      (item) => item.id === event.reminderTaskId,
    );
    expect(rescheduled?.runAt).toBe(rescheduledAt);
    expect(rescheduled?.scheduleRevision).toBe(2);
  });

  it('enforces truthful submission semantics for Preparing->Withdrawn/Rejected and status corrections', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const j1 = await seedJob(controller, 'Role 1');
    const j2 = await seedJob(controller, 'Role 2');

    // Preparing -> Withdrawn without submission: appliedAt stays undefined, submitted === 0
    const { application: a1 } = await controller.createApplication(
      { jobId: j1.id, status: 'preparing' },
      {},
      NOW,
    );
    const { application: withdrawnApp } = await controller.updateApplication(
      { id: a1.id, status: 'withdrawn', statusNote: 'Role closed before applying' },
      NOW,
    );
    expect(withdrawnApp.appliedAt).toBeUndefined();

    // Preparing -> Rejected without submission
    const { application: a2 } = await controller.createApplication(
      { jobId: j2.id, status: 'preparing' },
      {},
      NOW,
    );
    const { application: rejectedApp } = await controller.updateApplication(
      { id: a2.id, status: 'rejected' },
      NOW,
    );
    expect(rejectedApp.appliedAt).toBeUndefined();

    const tracker = await controller.getTrackerState(NOW);
    const radar = await controller.getRadarState(NOW);
    const stats = computeApplicationStats(tracker.applications, radar.jobs, NOW);
    expect(stats.total).toBe(2);
    expect(stats.closed).toBe(2);
    expect(stats.submitted).toBe(0);

    // Reverting mistaken Applied -> Preparing clears appliedAt
    const { application: applied } = await controller.updateApplication(
      { id: a1.id, status: 'applied' },
      NOW,
    );
    expect(applied.appliedAt).toBeDefined();
    const { application: reverted } = await controller.updateApplication(
      { id: a1.id, status: 'preparing' },
      NOW,
    );
    expect(reverted.appliedAt).toBeUndefined();
  });

  it('prevents concurrent duplicate applications for the same job', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const job = await seedJob(controller, 'Concurrent Role');

    const results = await Promise.allSettled([
      controller.createApplication({ jobId: job.id, status: 'preparing' }, {}, NOW),
      controller.createApplication({ jobId: job.id, status: 'preparing' }, {}, NOW),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect((await controller.getTrackerState(NOW)).applications).toHaveLength(1);
  });

  it('disables one-time reminders on missed/uncertain/notification-failure/closed-app and rejects past reminder creation & in-flight reset', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const job = await seedJob(controller, 'Reminder Role');
    const { application: app } = await controller.createApplication(
      { jobId: job.id, status: 'applied' },
      {},
      NOW,
    );

    // Past reminder date rejected, past event without reminder allowed
    await expect(
      controller.addApplicationEvent(
        {
          applicationId: app.id,
          kind: 'interview',
          title: 'Past Reminder',
          scheduledAt: new Date(NOW.getTime() - 60_000).toISOString(),
          createReminder: true,
        },
        NOW,
      ),
    ).rejects.toThrow(/must be in the future/i);

    await controller.addApplicationEvent(
      {
        applicationId: app.id,
        kind: 'interview',
        title: 'Yesterday Interview',
        scheduledAt: new Date(NOW.getTime() - 86_400_000).toISOString(),
        createReminder: false,
      },
      NOW,
    );

    // Notification failure on one-time reminder still disables task so it won't repeat
    vi.spyOn(fakeBrowser.notifications, 'create').mockRejectedValue(new Error('Notif blocked'));
    const futureAt = new Date(NOW.getTime() + 600_000);
    const { event: ev1 } = await controller.addApplicationEvent(
      {
        applicationId: app.id,
        kind: 'follow_up',
        title: 'Fail Notif Follow-up',
        scheduledAt: futureAt.toISOString(),
        createReminder: true,
        notificationsEnabled: true,
      },
      NOW,
    );
    if (!ev1.reminderTaskId) throw new Error('Expected ev1.reminderTaskId');
    await handleFiredAlarm(
      controller,
      ev1.reminderTaskId,
      futureAt.getTime(),
      new Date(futureAt.getTime() + 100),
    );
    const t1 = (await controller.getSchedulerState(NOW)).scheduler.tasks.find(
      (t) => t.id === ev1.reminderTaskId,
    );
    expect(t1?.enabled).toBe(false);
    expect(t1?.lastStatus).toBe('failed');

    // Missed one-time reminder outside grace window auto-disables
    const futureAt2 = new Date(NOW.getTime() + 60_000);
    const { event: ev2 } = await controller.addApplicationEvent(
      {
        applicationId: app.id,
        kind: 'interview',
        title: 'Missed Interview',
        scheduledAt: futureAt2.toISOString(),
        createReminder: true,
      },
      NOW,
    );
    const wayLater = new Date(futureAt2.getTime() + 120 * 60_000);
    await recoverAndReconcileScheduler(controller, wayLater);
    const t2 = (await controller.getSchedulerState(wayLater)).scheduler.tasks.find(
      (t) => t.id === ev2.reminderTaskId,
    );
    expect(t2?.lastStatus).toBe('missed');
    expect(t2?.enabled).toBe(false);

    // Closing application cancels upcoming events and disables linked reminders
    const futureAt3 = new Date(wayLater.getTime() + 3600_000);
    const { event: ev3 } = await controller.addApplicationEvent(
      {
        applicationId: app.id,
        kind: 'follow_up',
        title: 'Active Before Close',
        scheduledAt: futureAt3.toISOString(),
        createReminder: true,
      },
      wayLater,
    );
    await controller.updateApplication({ id: app.id, status: 'rejected' }, wayLater);
    const appAfterClose = (await controller.getTrackerState(wayLater)).applications[0];
    expect(appAfterClose?.events.find((e) => e.id === ev3.id)?.status).toBe('cancelled');
    const t3 = (await controller.getSchedulerState(wayLater)).scheduler.tasks.find(
      (t) => t.id === ev3.reminderTaskId,
    );
    expect(t3?.enabled).toBe(false);

    // In-flight reset rejects application reminder execution
    const j2 = await seedJob(controller, 'Inflight Role');
    const { application: app2 } = await controller.createApplication(
      { jobId: j2.id, status: 'applied' },
      {},
      wayLater,
    );
    const futureAt4 = new Date(wayLater.getTime() + 3600_000);
    const { event: ev4 } = await controller.addApplicationEvent(
      {
        applicationId: app2.id,
        kind: 'follow_up',
        title: 'Inflight Check',
        scheduledAt: futureAt4.toISOString(),
        createReminder: true,
      },
      wayLater,
    );
    const origVerify = controller.verifyApplicationReminderClaim.bind(controller);
    vi.spyOn(controller, 'verifyApplicationReminderClaim').mockImplementationOnce(
      async (...args) => {
        await controller.resetWorkspace(wayLater);
        return origVerify(...args);
      },
    );
    if (!ev4.reminderTaskId) throw new Error('Expected ev4.reminderTaskId');
    const inflightRes = await executeTaskOccurrence(
      controller,
      ev4.reminderTaskId,
      `${ev4.reminderTaskId}:inflight`,
      'scheduled',
      futureAt4,
      futureAt4,
    );
    expect(inflightRes.executed).toBe(false);
    expect(inflightRes.reason).toBe('stale_claim');
  });

  it('neutralizes CSV formula injection with leading whitespace/unicode and rejects invalid reminder references in WorkspaceDataSchema', () => {
    expect(sanitizeCsvCell('  =cmd|"/C calc"!A0')).toBe('"\'  =cmd|""/C calc""!A0"');
    expect(sanitizeCsvCell('\t@SUM(1,2)')).toBe('"\'\t@SUM(1,2)"');
    expect(sanitizeCsvCell('  +1+1')).toBe('"\'  +1+1"');
    expect(sanitizeCsvCell('  -1+1')).toBe('"\'  -1+1"');
    expect(sanitizeCsvCell('Normal text, "quoted" — Unicode ✓')).toBe(
      '"Normal text, ""quoted"" — Unicode ✓"',
    );
    expect(sanitizeCsvCell(undefined)).toBe('""');

    const csv = exportApplicationsCsv([], []);
    expect(csv.split('\n')).toHaveLength(1);

    // WorkspaceDataSchema rejects ScheduledTask with missing applicationId
    const badWorkspace = WorkspaceDataSchema.safeParse({
      settings: {
        theme: 'system',
        graceWindowMinutes: 60,
        notificationsEnabled: true,
        naukriIntegrationEnabled: false,
        updatedAt: NOW.toISOString(),
      },
      profile: { drafts: [], activeDraftId: null, snapshots: [], sessions: [], observations: [] },
      radar: { savedSearches: [], jobs: [], searchReviews: [] },
      scheduler: {
        tasks: [
          {
            id: 't-orphan',
            name: 'Orphan',
            kind: 'follow_up',
            enabled: false,
            notificationsEnabled: true,
            recurrenceMode: 'once',
            applicationId: 'missing-app',
            weekdays: [6],
            timeOfDay: '10:00',
            missedRunPolicy: 'notify_within_grace',
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
          },
        ],
        logs: [],
        completedKeys: [],
      },
      tracker: { applications: [] },
    });
    expect(badWorkspace.success).toBe(false);
    expect(BACKUP_FORMAT_ID).toBe('careerdot-backup');
    expect(CURRENT_SCHEMA_VERSION).toBe(5);
  });
});

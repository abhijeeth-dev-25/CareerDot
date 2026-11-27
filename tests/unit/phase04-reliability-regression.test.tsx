import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { SchedulerSection } from '@/src/features/scheduler/SchedulerSection';
import {
  ensureSchedulerReady,
  handleFiredAlarm,
  reconcileAndSyncAlarms,
  recoverAndReconcileScheduler,
  resetSchedulerReadyForTests,
} from '@/src/features/scheduler/executor';
import {
  buildNotificationId,
  parseNotificationTargetSection,
} from '@/src/features/scheduler/notifications';
import { STORAGE_KEYS, StorageController, createBrowserStorageAdapter } from '@/src/shared/storage';

const NOW = new Date(2026, 10, 28, 8, 20, 0, 0); // Sat 2026-11-28 08:20 local

describe('Phase 04 independent scheduler reliability regressions', () => {
  beforeEach(() => {
    resetSchedulerReadyForTests();
  });

  it('prevents newly created or edited schedules from executing earlier same-day occurrences within grace window', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const notifSpy = vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValue();

    // Created at 08:20 for 08:00 daily (20 min ago, inside 60-min grace window)
    const { task } = await controller.createScheduledTask(
      {
        name: 'Morning Check',
        kind: 'profile_review',
        timeOfDay: '08:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      NOW,
    );

    await recoverAndReconcileScheduler(controller, NOW);
    expect(notifSpy).not.toHaveBeenCalled();

    // Next scheduled alarm must be tomorrow 08:00, not today
    const alarms = await fakeBrowser.alarms.getAll();
    const alarm = alarms.find((a) => a.name.endsWith(task.id));
    expect(alarm?.scheduledTime).toBe(new Date(2026, 10, 29, 8, 0, 0, 0).getTime());

    // Editing time to 08:10 at 08:20 also must not trigger recovery for 08:10
    await controller.updateScheduledTask(
      {
        id: task.id,
        name: 'Morning Check',
        kind: 'profile_review',
        timeOfDay: '08:10',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      NOW,
    );
    await recoverAndReconcileScheduler(controller, NOW);
    expect(notifSpy).not.toHaveBeenCalled();
  });

  it('rejects stale queued alarms after a schedule edit or weekday change', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    const createdAt = new Date(2026, 10, 28, 7, 0, 0, 0);
    await controller.initialize('system', createdAt, true);
    const notifSpy = vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValue();

    const { task } = await controller.createScheduledTask(
      {
        name: 'Daily Sync',
        kind: 'job_search',
        timeOfDay: '08:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      createdAt,
    );

    // Edit time to 09:00 at 07:30, then an obsolete 08:00 alarm fires
    const editedAt = new Date(2026, 10, 28, 7, 30, 0, 0);
    await controller.updateScheduledTask(
      {
        id: task.id,
        name: 'Daily Sync',
        kind: 'job_search',
        timeOfDay: '09:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      editedAt,
    );

    const staleRes = await handleFiredAlarm(
      controller,
      task.id,
      new Date(2026, 10, 28, 8, 0, 0, 0).getTime(),
      new Date(2026, 10, 28, 8, 0, 1, 0),
    );
    expect(staleRes.executed).toBe(false);
    expect(staleRes.reason).toBe('stale_occurrence');
    expect(notifSpy).not.toHaveBeenCalled();
  });

  it('prevents duplicate re-execution via per-task watermark even after logs and completedKeys are pruned', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    const createdAt = new Date(2026, 10, 28, 7, 0, 0, 0);
    await controller.initialize('system', createdAt, true);
    const notifSpy = vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValue();

    const { task } = await controller.createScheduledTask(
      {
        name: 'Watermark Task',
        kind: 'profile_review',
        timeOfDay: '08:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      createdAt,
    );

    const fireMs = new Date(2026, 10, 28, 8, 0, 0, 0).getTime();
    await handleFiredAlarm(controller, task.id, fireMs, new Date(fireMs + 500));
    expect(notifSpy).toHaveBeenCalledTimes(1);

    // Simulate pruning ALL logs and completedKeys
    const { scheduler } = await controller.getSchedulerState(NOW);
    await fakeBrowser.storage.local.set({
      [STORAGE_KEYS.SCHEDULER]: {
        tasks: scheduler.tasks,
        logs: [],
        completedKeys: [],
      },
    });

    // Recovery at 08:20 must NOT re-run 08:00 because lastHandledOccurrenceAt watermark is set
    await recoverAndReconcileScheduler(controller, NOW);
    expect(notifSpy).toHaveBeenCalledTimes(1);
  });

  it('runs single-flight ensureSchedulerReady once per SW instance and protects active in-flight runs', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    const { task } = await controller.createScheduledTask(
      {
        name: 'Active Run',
        kind: 'custom',
        timeOfDay: '09:00',
        weekdays: [6],
        enabled: true,
        notificationsEnabled: true,
      },
      NOW,
    );

    // Concurrent ensureSchedulerReady calls execute recovery only once
    const spy = vi.spyOn(controller, 'applyRecoveryPlan');
    await Promise.all([
      ensureSchedulerReady(controller, NOW),
      ensureSchedulerReady(controller, NOW),
    ]);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();

    // An active 'running' log started 5 seconds ago is NOT clobbered by in-process recovery
    await controller.claimTaskExecution(task.id, `${task.id}:manual:active`, 'manual', NOW, NOW);
    await recoverAndReconcileScheduler(controller, new Date(NOW.getTime() + 5_000), {
      treatRunningAsStale: false,
    });
    const { scheduler } = await controller.getSchedulerState(NOW);
    expect(scheduler.logs.find((l) => l.executionKey === `${task.id}:manual:active`)?.status).toBe(
      'running',
    );
  });

  it('prevents in-flight execution from writing into a workspace replaced by the exact same backup', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    const createdAt = new Date(2026, 10, 28, 7, 0, 0, 0);
    await controller.initialize('system', createdAt, true);

    const { task } = await controller.createScheduledTask(
      {
        name: 'Race Task',
        kind: 'profile_review',
        timeOfDay: '08:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      createdAt,
    );

    const exported = await controller.exportBackup(createdAt);

    // Claim execution before backup re-import
    const scheduledFor = new Date(2026, 10, 28, 8, 0, 0, 0);
    const claim = await controller.claimTaskExecution(
      task.id,
      `${task.id}:2026-11-28:08:00`,
      'scheduled',
      scheduledFor,
      NOW,
    );
    expect(claim.claimed).toBe(true);
    if (!claim.claimed) return;

    // Re-import the SAME backup (same task.id & task.createdAt, but new workspaceEpoch!)
    await controller.importBackup(JSON.stringify(exported), NOW);

    const committed = await controller.completeTaskExecution(
      claim.logId,
      claim.task.id,
      claim.workspaceEpoch,
      claim.scheduleRevision,
      'scheduled',
      `${task.id}:2026-11-28:08:00`,
      'succeeded',
      'done',
      NOW,
    );
    expect(committed).toBe(false);
  });

  it('surfaces alarm registration failures in storage and SchedulerSection UI', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    await controller.createScheduledTask(
      {
        name: 'Failing Alarm Task',
        kind: 'custom',
        timeOfDay: '09:00',
        weekdays: [6],
        enabled: true,
        notificationsEnabled: true,
      },
      NOW,
    );

    vi.spyOn(fakeBrowser.alarms, 'create').mockRejectedValueOnce(new Error('Alarm quota reached'));
    const res = await reconcileAndSyncAlarms(controller, NOW);
    expect(res.errors).toContain('Alarm quota reached');

    const { scheduler } = await controller.getSchedulerState(NOW);
    expect(scheduler.tasks[0]?.alarmSyncError).toBe('Alarm quota reached');

    render(<SchedulerSection loading={false} tasks={scheduler.tasks} onChanged={vi.fn()} />);
    await waitFor(() => {
      expect(
        screen.getByText(/Alarm registration failed: Alarm quota reached/i),
      ).toBeInTheDocument();
    });
  });

  it('routes notification clicks to the expected dashboard section and migrates v1 backup on import', async () => {
    const notifId = buildNotificationId('task-1:2026-11-28:09:00', 'applications');
    expect(parseNotificationTargetSection(notifId)).toBe('applications');
    expect(parseNotificationTargetSection('unrelated-notif')).toBeNull();

    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const v1Backup = {
      format: 'careerdot-backup',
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
        profile: { draft: null, snapshots: [] },
        radar: { savedSearches: [], jobs: [] },
        scheduler: {
          tasks: [
            {
              id: 'v1-task',
              name: 'Imported v1 Task',
              kind: 'profile_review',
              enabled: true,
              weekdays: [1, 3],
              timeOfDay: '09:00',
              missedRunPolicy: 'notify_within_grace',
              createdAt: NOW.toISOString(),
              updatedAt: NOW.toISOString(),
            },
          ],
          logs: [],
        },
        tracker: { applications: [] },
      },
    };

    const imported = await controller.importBackup(JSON.stringify(v1Backup), NOW);
    expect(imported.settings.naukriIntegrationEnabled).toBe(false);
    const { scheduler } = await controller.getSchedulerState(NOW);
    expect(scheduler.tasks[0]?.enabled).toBe(false);
  });
});

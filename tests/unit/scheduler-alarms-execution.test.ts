import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  CAREERDOT_ALARM_PREFIX,
  getAlarmName,
  reconcileAlarms,
} from '@/src/features/scheduler/alarms';
import {
  executeManualRun,
  handleFiredAlarm,
  recoverAndReconcileScheduler,
} from '@/src/features/scheduler/executor';
import { TASK_HANDLERS } from '@/src/features/scheduler/handlers';
import {
  CURRENT_SCHEMA_VERSION,
  STORAGE_KEYS,
  StorageController,
  createBrowserStorageAdapter,
  initializeOrMigrateStorage,
} from '@/src/shared/storage';

const NOW = new Date(2026, 10, 28, 8, 0, 0, 0); // Sat 2026-11-28 08:00 local

describe('scheduler alarm lifecycle, execution, and recovery', () => {
  it('reconciles alarms on create, edit, disable, enable, delete, and preserves unrelated alarms', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    await fakeBrowser.alarms.create('unrelated:external', { when: NOW.getTime() + 60_000 });

    const { task, tasks: afterCreate } = await controller.createScheduledTask(
      {
        name: 'Morning Check',
        kind: 'profile_review',
        timeOfDay: '09:30',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      NOW,
    );
    await reconcileAlarms(afterCreate, NOW);

    let alarms = await fakeBrowser.alarms.getAll();
    expect(alarms.some((a) => a.name === getAlarmName(task.id))).toBe(true);
    expect(alarms.some((a) => a.name === 'unrelated:external')).toBe(true);

    // Edit time -> replaces alarm scheduledTime
    const { tasks: afterEdit } = await controller.updateScheduledTask(
      {
        id: task.id,
        name: 'Morning Check',
        kind: 'profile_review',
        timeOfDay: '10:15',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      NOW,
    );
    await reconcileAlarms(afterEdit, NOW);
    const editedAlarm = (await fakeBrowser.alarms.getAll()).find(
      (a) => a.name === getAlarmName(task.id),
    );
    expect(editedAlarm?.scheduledTime).toBe(new Date(2026, 10, 28, 10, 15, 0, 0).getTime());

    // Disable -> removes alarm
    const { tasks: afterDisable } = await controller.toggleScheduledTask(task.id, false, NOW);
    await reconcileAlarms(afterDisable, NOW);
    alarms = await fakeBrowser.alarms.getAll();
    expect(alarms.some((a) => a.name === getAlarmName(task.id))).toBe(false);
    expect(alarms.some((a) => a.name === 'unrelated:external')).toBe(true);

    // Enable -> recreates alarm
    const { tasks: afterEnable } = await controller.toggleScheduledTask(task.id, true, NOW);
    await reconcileAlarms(afterEnable, NOW);
    expect((await fakeBrowser.alarms.getAll()).some((a) => a.name === getAlarmName(task.id))).toBe(
      true,
    );

    // Delete -> removes alarm
    const afterDelete = await controller.deleteScheduledTask(task.id, NOW);
    await reconcileAlarms(afterDelete, NOW);
    expect(
      (await fakeBrowser.alarms.getAll()).some((a) => a.name.startsWith(CAREERDOT_ALARM_PREFIX)),
    ).toBe(false);
  });

  it('prevents duplicate and concurrent executions of the same occurrence', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const notifSpy = vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValue();

    const { task } = await controller.createScheduledTask(
      {
        name: 'Daily Radar',
        kind: 'job_search',
        timeOfDay: '09:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      NOW,
    );

    const scheduledMs = new Date(2026, 10, 28, 9, 0, 0, 0).getTime();
    const fireTime = new Date(scheduledMs + 1000);

    // Concurrent duplicate alarm deliveries -> only one executes
    const [r1, r2] = await Promise.all([
      handleFiredAlarm(controller, task.id, scheduledMs, fireTime),
      handleFiredAlarm(controller, task.id, scheduledMs, fireTime),
    ]);

    expect([r1.executed, r2.executed].filter(Boolean)).toHaveLength(1);
    expect(notifSpy).toHaveBeenCalledTimes(1);

    // Manual Run Now uses a distinct manual key and succeeds independently
    const manual = await executeManualRun(controller, task.id, fireTime);
    expect(manual.executed).toBe(true);
    expect(manual.status).toBe('succeeded');
    expect(notifSpy).toHaveBeenCalledTimes(2);
  });

  it('handles disabled/deleted tasks, notification failures, notification-disabled prefs, and handler rejections', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    const { task } = await controller.createScheduledTask(
      {
        name: 'Follow-up',
        kind: 'follow_up',
        timeOfDay: '09:00',
        weekdays: [6],
        enabled: false,
        notificationsEnabled: true,
      },
      NOW,
    );

    // Disabled task alarm is ignored
    const disabledRes = await handleFiredAlarm(
      controller,
      task.id,
      new Date(2026, 10, 28, 9, 0, 0, 0).getTime(),
      NOW,
    );
    expect(disabledRes.executed).toBe(false);
    expect(disabledRes.reason).toBe('disabled');

    // Notification API rejection records 'failed'
    vi.spyOn(fakeBrowser.notifications, 'create').mockRejectedValueOnce(
      new Error('Notifications blocked'),
    );
    const failedNotif = await executeManualRun(controller, task.id, NOW);
    expect(failedNotif.executed).toBe(true);
    expect(failedNotif.status).toBe('failed');

    // Task with notificationsEnabled: false succeeds silently
    await controller.updateScheduledTask(
      {
        id: task.id,
        name: 'Follow-up',
        kind: 'follow_up',
        timeOfDay: '09:00',
        weekdays: [6],
        enabled: true,
        notificationsEnabled: false,
      },
      NOW,
    );
    const silentRes = await executeManualRun(controller, task.id, NOW);
    expect(silentRes.executed).toBe(true);
    expect(silentRes.status).toBe('succeeded');

    // Handler rejection records 'failed'
    const handlerSpy = vi
      .spyOn(TASK_HANDLERS, 'follow_up')
      .mockRejectedValueOnce(new Error('Handler boom'));
    const handlerFail = await executeManualRun(controller, task.id, NOW);
    expect(handlerFail.status).toBe('failed');
    handlerSpy.mockRestore();
  });

  it('recovers stale running executions as uncertain and handles missed-run grace window', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const notifSpy = vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValue();

    // Seed Task A created 1 hour before NOW so 07:40 today is eligible for recovery
    const createdEarlier = new Date(NOW.getTime() - 60 * 60_000);
    const { task: taskWithinGrace } = await controller.createScheduledTask(
      {
        name: 'Within Grace',
        kind: 'profile_review',
        timeOfDay: '07:40',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      createdEarlier,
    );

    // Task B: created 4 hours before NOW so 05:00 today is eligible & outside 60 min grace window
    const createdMuchEarlier = new Date(NOW.getTime() - 4 * 60 * 60_000);
    const { task: taskExpired } = await controller.createScheduledTask(
      {
        name: 'Outside Grace',
        kind: 'custom',
        timeOfDay: '05:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      createdMuchEarlier,
    );

    // Seed a stale 'running' log from an interrupted SW
    await controller.appendExecutionLog(
      {
        id: 'stale-1',
        taskId: taskExpired.id,
        taskName: taskExpired.name,
        executionKey: `${taskExpired.id}:2026-11-27:05:00`,
        triggerSource: 'scheduled',
        scheduledFor: new Date(2026, 10, 27, 5, 0, 0, 0).toISOString(),
        status: 'running',
        startedAt: new Date(2026, 10, 27, 5, 0, 0, 0).toISOString(),
      },
      NOW,
    );

    await recoverAndReconcileScheduler(controller, NOW, { treatRunningAsStale: true });

    const { scheduler } = await controller.getSchedulerState(NOW);
    const staleLog = scheduler.logs.find((l) => l.id === 'stale-1');
    expect(staleLog?.status).toBe('uncertain');

    const missedLog = scheduler.logs.find(
      (l) => l.taskId === taskExpired.id && l.status === 'missed',
    );
    expect(missedLog).toBeDefined();

    const recoveredLog = scheduler.logs.find(
      (l) => l.taskId === taskWithinGrace.id && l.status === 'succeeded',
    );
    expect(recoveredLog).toBeDefined();
    expect(recoveredLog?.triggerSource).toBe('recovery');
    expect(notifSpy).toHaveBeenCalledTimes(1);

    // Running recovery again does NOT duplicate the recovered run
    await recoverAndReconcileScheduler(controller, NOW, { treatRunningAsStale: true });
    expect(notifSpy).toHaveBeenCalledTimes(1);
  });

  it('migrates v1 storage schema to v2 cleanly and prevents in-flight execution from recreating reset data', async () => {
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
      [STORAGE_KEYS.PROFILE]: { draft: null, snapshots: [] },
      [STORAGE_KEYS.RADAR]: { savedSearches: [], jobs: [] },
      [STORAGE_KEYS.SCHEDULER]: {
        tasks: [
          {
            id: 'v1-task',
            name: 'Legacy Task',
            kind: 'profile_review',
            enabled: true,
            weekdays: [1, 3],
            timeOfDay: '09:00',
            missedRunPolicy: 'notify_within_grace',
            createdAt: NOW.toISOString(),
            updatedAt: NOW.toISOString(),
          },
        ],
        logs: [
          {
            id: 'v1-log',
            taskId: 'v1-task',
            executionKey: 'v1-task:2026-11-25:09:00',
            status: 'succeeded',
            startedAt: NOW.toISOString(),
          },
        ],
      },
      [STORAGE_KEYS.TRACKER]: { applications: [] },
    });

    const migrated = await initializeOrMigrateStorage(adapter, { now: NOW });
    expect(migrated.migratedSchema).toBe(true);
    expect(migrated.meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);

    const controller = new StorageController(adapter);
    const { scheduler } = await controller.getSchedulerState(NOW);
    expect(scheduler.tasks[0]?.notificationsEnabled).toBe(true);
    expect(scheduler.logs[0]?.taskName).toBe('Scheduled Reminder');
    expect(scheduler.completedKeys).toEqual([]);

    // In-flight completion guard: if reset happens before completeTaskExecution, it returns false
    const completed = await controller.completeTaskExecution(
      'nonexistent-log',
      'v1-task',
      'wrong-epoch',
      1,
      'scheduled',
      'key-1',
      'succeeded',
      'done',
      NOW,
    );
    expect(completed).toBe(false);
  });
});

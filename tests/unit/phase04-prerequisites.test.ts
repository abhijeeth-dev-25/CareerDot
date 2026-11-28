import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  ensureSchedulerReady,
  executeManualRun,
  reconcileAndSyncAlarms,
  resetSchedulerReadyForTests,
} from '@/src/features/scheduler/executor';
import { StorageController, createBrowserStorageAdapter } from '@/src/shared/storage';

const NOW = new Date(2026, 10, 28, 9, 0, 0, 0);

describe('Phase 04 final prerequisites', () => {
  it('allows future ensureSchedulerReady() attempts after an initial rejection', async () => {
    resetSchedulerReadyForTests();
    const controller = new StorageController(createBrowserStorageAdapter());

    const spy = vi
      .spyOn(controller, 'applyRecoveryPlan')
      .mockRejectedValueOnce(new Error('Transient storage error'));

    await expect(ensureSchedulerReady(controller, NOW)).rejects.toThrow('Transient storage error');
    spy.mockRestore();

    // Subsequent call must NOT be stuck on the rejected promise and must succeed
    await expect(ensureSchedulerReady(controller, NOW)).resolves.toBeUndefined();
  });

  it('distinguishes notification submitted, notification disabled, and notification failure outcomes', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);

    const { task: notifTask } = await controller.createScheduledTask(
      {
        name: 'With Notif',
        kind: 'profile_review',
        timeOfDay: '10:00',
        weekdays: [6],
        enabled: true,
        notificationsEnabled: true,
      },
      NOW,
    );

    const { task: silentTask } = await controller.createScheduledTask(
      {
        name: 'Silent',
        kind: 'profile_review',
        timeOfDay: '10:00',
        weekdays: [6],
        enabled: true,
        notificationsEnabled: false,
      },
      NOW,
    );

    vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValueOnce();
    const submitted = await executeManualRun(controller, notifTask.id, NOW);
    expect(submitted.status).toBe('succeeded');

    const silent = await executeManualRun(controller, silentTask.id, NOW);
    expect(silent.status).toBe('succeeded');
    expect(silent.reason).toContain('notification disabled');

    vi.spyOn(fakeBrowser.notifications, 'create').mockRejectedValueOnce(
      new Error('Permission denied'),
    );
    const failed = await executeManualRun(controller, notifTask.id, NOW);
    expect(failed.status).toBe('failed');
    expect(failed.reason).toContain('Permission denied');
  });

  it('recovers cleanly when alarm reconciliation fails and is later retried', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    const { task } = await controller.createScheduledTask(
      {
        name: 'Retryable Task',
        kind: 'custom',
        timeOfDay: '11:00',
        weekdays: [6],
        enabled: true,
        notificationsEnabled: true,
      },
      NOW,
    );

    const getAllSpy = vi
      .spyOn(fakeBrowser.alarms, 'getAll')
      .mockRejectedValueOnce(new Error('Alarms API unavailable'));

    const failedRes = await reconcileAndSyncAlarms(controller, NOW);
    expect(failedRes.errors).toContain('Alarms API unavailable');
    let state = await controller.getSchedulerState(NOW);
    expect(state.scheduler.tasks[0]?.alarmSyncError).toBe('Alarms API unavailable');

    getAllSpy.mockRestore();
    const retriedRes = await reconcileAndSyncAlarms(controller, NOW);
    expect(retriedRes.errors).toEqual([]);
    state = await controller.getSchedulerState(NOW);
    expect(state.scheduler.tasks[0]?.id).toBe(task.id);
    expect(state.scheduler.tasks[0]?.alarmSyncError).toBeUndefined();
  });
});

import type {
  ApplyRecoveryOptions,
  ExecutionStatus,
  StorageController,
  TriggerSource,
} from '@/src/shared/storage';
import { reconcileAlarms, type AlarmReconcileResult } from './alarms';
import { TASK_HANDLERS } from './handlers';
import { sendReminderNotification } from './notifications';
import { computeLatestDueOccurrence, formatOccurrenceKey } from './recurrence';

export interface ExecuteOccurrenceResult {
  executed: boolean;
  status?: ExecutionStatus | undefined;
  reason?: string | undefined;
}

let readyPromise: Promise<void> | null = null;

/**
 * Single-flight scheduler initialization & recovery per service worker instance.
 * Ensures that whichever event wakes up a terminated SW (onInstalled, onStartup,
 * onAlarm, onMessage), stale 'running' runs are recovered and alarms are reconciled once.
 */
export function ensureSchedulerReady(
  controller: StorageController,
  now: Date = new Date(),
): Promise<void> {
  if (!readyPromise) {
    readyPromise = recoverAndReconcileScheduler(controller, now, {
      treatRunningAsStale: true,
    }).catch((err: unknown) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

export function resetSchedulerReadyForTests(): void {
  readyPromise = null;
}

/**
 * Reconciles Chrome alarms against persisted tasks and records any per-task
 * alarm registration errors back into storage so UI never hides failures.
 */
export async function reconcileAndSyncAlarms(
  controller: StorageController,
  now: Date = new Date(),
): Promise<AlarmReconcileResult> {
  const { scheduler } = await controller.getSchedulerState(now);
  const res = await reconcileAlarms(scheduler.tasks, now);
  await controller.updateTaskAlarmErrors(res.errorsByTaskId);
  return res;
}

/**
 * Executes a single task occurrence without holding the storage lock during
 * notification delivery or alarm reconciliation.
 */
export async function executeTaskOccurrence(
  controller: StorageController,
  taskId: string,
  executionKey: string,
  triggerSource: TriggerSource,
  scheduledFor: Date,
  now: Date = new Date(),
): Promise<ExecuteOccurrenceResult> {
  const claim = await controller.claimTaskExecution(
    taskId,
    executionKey,
    triggerSource,
    scheduledFor,
    now,
  );

  if (!claim.claimed) {
    return { executed: false, reason: claim.reason };
  }

  let status: Exclude<ExecutionStatus, 'pending' | 'running'> = 'succeeded';
  let message: string | undefined;

  try {
    if (claim.task.kind === 'profile_review') {
      const sessionResult = await controller.startMaintenanceSession(
        undefined,
        triggerSource,
        executionKey,
        now,
        {
          taskId: claim.task.id,
          workspaceEpoch: claim.workspaceEpoch,
          scheduleRevision: claim.scheduleRevision,
        },
      );
      if (sessionResult.skippedReason === 'stale_claim') {
        await controller.completeTaskExecution(
          claim.logId,
          claim.task.id,
          claim.workspaceEpoch,
          claim.scheduleRevision,
          triggerSource,
          executionKey,
          'uncertain',
          'Skipped due to concurrent schedule change or reset.',
          new Date(),
        );
        return { executed: false, reason: 'stale_claim' };
      }
    } else if (claim.task.kind === 'job_search') {
      const reviewResult = await controller.startSearchReviewSession(
        triggerSource,
        executionKey,
        now,
        {
          taskId: claim.task.id,
          workspaceEpoch: claim.workspaceEpoch,
          scheduleRevision: claim.scheduleRevision,
        },
      );
      if (reviewResult.skippedReason === 'stale_claim') {
        await controller.completeTaskExecution(
          claim.logId,
          claim.task.id,
          claim.workspaceEpoch,
          claim.scheduleRevision,
          triggerSource,
          executionKey,
          'uncertain',
          'Skipped due to concurrent schedule change or reset.',
          new Date(),
        );
        return { executed: false, reason: 'stale_claim' };
      }
    } else if (claim.task.kind === 'follow_up' && claim.task.applicationId) {
      const validAppReminder = await controller.verifyApplicationReminderClaim(
        claim.task.applicationId,
        claim.task.applicationEventId,
        claim.task.id,
        claim.workspaceEpoch,
        claim.scheduleRevision,
        triggerSource,
      );
      if (!validAppReminder) {
        await controller.completeTaskExecution(
          claim.logId,
          claim.task.id,
          claim.workspaceEpoch,
          claim.scheduleRevision,
          triggerSource,
          executionKey,
          'uncertain',
          'Skipped due to closed application, cancelled event, or concurrent change.',
          new Date(),
        );
        return { executed: false, reason: 'stale_claim' };
      }
    }

    const handler = TASK_HANDLERS[claim.task.kind];
    const payload = await handler(claim.task);

    if (claim.globalNotificationsEnabled && claim.task.notificationsEnabled) {
      const delivery = await sendReminderNotification(executionKey, payload);
      if (delivery.submitted) {
        message = payload.message;
      } else {
        status = 'failed';
        message = delivery.error ?? 'Notification delivery failed.';
      }
    } else {
      message = 'Reminder recorded locally; notification disabled.';
    }
  } catch (err) {
    status = 'failed';
    message = err instanceof Error ? err.message : 'Task handler failed.';
  }

  await controller.completeTaskExecution(
    claim.logId,
    claim.task.id,
    claim.workspaceEpoch,
    claim.scheduleRevision,
    triggerSource,
    executionKey,
    status,
    message,
    new Date(),
  );

  return { executed: true, status, reason: message };
}

/**
 * Handles a fired Chrome alarm: determines the due occurrence key, executes it
 * idempotently, and reconciles the next future alarm.
 */
export async function handleFiredAlarm(
  controller: StorageController,
  taskId: string,
  scheduledTimeMs: number,
  now: Date = new Date(),
): Promise<ExecuteOccurrenceResult> {
  const scheduledFor = new Date(scheduledTimeMs);
  const executionKey = formatOccurrenceKey(taskId, scheduledFor);
  const result = await executeTaskOccurrence(
    controller,
    taskId,
    executionKey,
    'scheduled',
    scheduledFor,
    now,
  );

  await reconcileAndSyncAlarms(controller, now);
  return result;
}

/**
 * Triggers an immediate manual Run Now execution with a distinct manual executionKey.
 */
export async function executeManualRun(
  controller: StorageController,
  taskId: string,
  now: Date = new Date(),
): Promise<ExecuteOccurrenceResult> {
  const executionKey = `${taskId}:manual:${String(now.getTime())}:${crypto.randomUUID().slice(0, 8)}`;
  return executeTaskOccurrence(controller, taskId, executionKey, 'manual', now, now);
}

/**
 * Startup / wakeup recovery:
 * 1. Marks stale 'running' logs as 'uncertain'.
 * 2. Recovers at most one missed occurrence within the grace window, or marks older ones 'missed'.
 * 3. Reconciles all Chrome alarms against enabled tasks and syncs alarm errors.
 */
export async function recoverAndReconcileScheduler(
  controller: StorageController,
  now: Date = new Date(),
  options: ApplyRecoveryOptions = {},
): Promise<void> {
  const plan = await controller.applyRecoveryPlan(
    (task, refNow) => {
      const latestDue = computeLatestDueOccurrence(task, refNow);
      if (!latestDue) {
        return null;
      }
      return {
        occurrence: latestDue,
        key: formatOccurrenceKey(task.id, latestDue),
      };
    },
    now,
    options,
  );

  for (const run of plan.dueRecoveryRuns) {
    await executeTaskOccurrence(
      controller,
      run.task.id,
      run.executionKey,
      'recovery',
      run.scheduledFor,
      now,
    );
  }

  await reconcileAndSyncAlarms(controller, now);
}

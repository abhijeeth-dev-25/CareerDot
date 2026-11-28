import type { ScheduledTask } from '@/src/shared/storage';
import { computeNextOccurrence } from './recurrence';

export const CAREERDOT_ALARM_PREFIX = 'careerd:task:' as const;

export function getAlarmName(taskId: string): string {
  return `${CAREERDOT_ALARM_PREFIX}${taskId}`;
}

export function parseAlarmTaskId(alarmName: string): string | null {
  if (!alarmName.startsWith(CAREERDOT_ALARM_PREFIX)) {
    return null;
  }
  const taskId = alarmName.slice(CAREERDOT_ALARM_PREFIX.length).trim();
  return taskId.length > 0 ? taskId : null;
}

export interface AlarmReconcileResult {
  created: string[];
  cleared: string[];
  errors: string[];
  errorsByTaskId: Record<string, string>;
}

let alarmQueue: Promise<unknown> = Promise.resolve();

function enqueueAlarmOp<T>(op: () => Promise<T>): Promise<T> {
  const next = alarmQueue.then(op, op);
  alarmQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

/**
 * Reconciles Chrome alarms against persisted enabled ScheduledTasks:
 * - Serialized so an older reconciliation cannot overwrite a newer one.
 * - Preserves all unrelated alarms not prefixed with CAREERDOT_ALARM_PREFIX.
 * - Clears alarms for disabled, deleted, or invalid tasks.
 * - Creates/updates one-shot alarms for each enabled task's next local occurrence.
 */
export function reconcileAlarms(
  tasks: readonly ScheduledTask[],
  now: Date = new Date(),
): Promise<AlarmReconcileResult> {
  return enqueueAlarmOp(async () => {
    const result: AlarmReconcileResult = {
      created: [],
      cleared: [],
      errors: [],
      errorsByTaskId: {},
    };

    interface AlarmRecord {
      name: string;
      scheduledTime: number;
    }
    let existingAlarms: AlarmRecord[];
    try {
      existingAlarms = await browser.alarms.getAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to query existing Chrome alarms.';
      result.errors.push(msg);
      for (const t of tasks) {
        if (t.enabled) {
          result.errorsByTaskId[t.id] = msg;
        }
      }
      return result;
    }

    const enabledByAlarmName = new Map<string, { task: ScheduledTask; nextWhen: number }>();
    for (const task of tasks) {
      if (!task.enabled) {
        continue;
      }
      const next = computeNextOccurrence(task, now);
      if (!next) {
        result.errorsByTaskId[task.id] = 'Unable to compute next scheduled occurrence.';
        continue;
      }
      enabledByAlarmName.set(getAlarmName(task.id), {
        task,
        nextWhen: next.getTime(),
      });
    }

    const existingByName = new Map<string, AlarmRecord>();
    for (const alarm of existingAlarms) {
      existingByName.set(alarm.name, alarm);
      if (!alarm.name.startsWith(CAREERDOT_ALARM_PREFIX)) {
        continue;
      }
      if (!enabledByAlarmName.has(alarm.name)) {
        try {
          await browser.alarms.clear(alarm.name);
          result.cleared.push(alarm.name);
        } catch (err) {
          result.errors.push(
            err instanceof Error ? err.message : `Failed to clear obsolete alarm ${alarm.name}.`,
          );
        }
      }
    }

    for (const [alarmName, { task, nextWhen }] of enabledByAlarmName.entries()) {
      const existing = existingByName.get(alarmName);
      if (existing && Math.abs(existing.scheduledTime - nextWhen) <= 1000) {
        continue;
      }
      try {
        await browser.alarms.create(alarmName, { when: nextWhen });
        result.created.push(alarmName);
      } catch (err) {
        const msg = err instanceof Error ? err.message : `Failed to schedule alarm ${alarmName}.`;
        result.errors.push(msg);
        result.errorsByTaskId[task.id] = msg;
      }
    }

    return result;
  });
}

/**
 * Clears all CareerDot-owned alarms while preserving unrelated alarms.
 */
export function clearAllCareerDotAlarms(): Promise<void> {
  return enqueueAlarmOp(async () => {
    try {
      const alarms = await browser.alarms.getAll();
      for (const alarm of alarms) {
        if (alarm.name.startsWith(CAREERDOT_ALARM_PREFIX)) {
          try {
            await browser.alarms.clear(alarm.name);
          } catch {
            // Best-effort alarm cleanup after workspace reset.
          }
        }
      }
    } catch {
      // Best-effort alarm cleanup if Chrome alarms API is unavailable.
    }
  });
}

import { useCallback, useEffect, useState } from 'react';
import { getSchedulerStateClient } from '@/src/shared/messaging/schedulerClient';
import {
  STORAGE_KEYS,
  SchedulerCollectionSchema,
  type ExecutionLog,
  type ScheduledTask,
} from '@/src/shared/storage';
import { computeNextOccurrence } from './recurrence';

export interface UpcomingReminder {
  task: ScheduledTask;
  nextOccurrence: Date;
}

export interface SchedulerViewState {
  loading: boolean;
  tasks: ScheduledTask[];
  logs: ExecutionLog[];
  refresh: () => Promise<void>;
}

/**
 * Computes enabled tasks sorted by their nearest upcoming local occurrence.
 */
export function getUpcomingReminders(
  tasks: readonly ScheduledTask[],
  now: Date = new Date(),
): UpcomingReminder[] {
  const upcoming: UpcomingReminder[] = [];
  for (const task of tasks) {
    if (!task.enabled) {
      continue;
    }
    const nextOccurrence = computeNextOccurrence(task, now);
    if (nextOccurrence) {
      upcoming.push({ task, nextOccurrence });
    }
  }
  upcoming.sort((a, b) => a.nextOccurrence.getTime() - b.nextOccurrence.getTime());
  return upcoming;
}

/**
 * Subscribes to persisted scheduler tasks and execution logs via background messaging
 * and live chrome.storage.onChanged updates.
 */
export function useSchedulerState(): SchedulerViewState {
  const [loading, setLoading] = useState(true);
  const [tasks, setTasks] = useState<ScheduledTask[]>([]);
  const [logs, setLogs] = useState<ExecutionLog[]>([]);

  const refresh = useCallback(async () => {
    const result = await getSchedulerStateClient();
    if (result.ok) {
      setTasks(result.data.scheduler.tasks);
      setLogs(result.data.scheduler.logs);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const result = await getSchedulerStateClient();
      if (cancelled) return;
      if (result.ok) {
        setTasks(result.data.scheduler.tasks);
        setLogs(result.data.scheduler.logs);
      }
      setLoading(false);
    };
    void load();

    const handleStorageChanged = (
      changes: Record<string, { newValue?: unknown }>,
      areaName: string,
    ) => {
      if (areaName !== 'local') {
        return;
      }
      const schedulerChange = changes[STORAGE_KEYS.SCHEDULER];
      if (!schedulerChange) {
        return;
      }
      const parsed = SchedulerCollectionSchema.safeParse(schedulerChange.newValue);
      if (parsed.success) {
        setTasks(parsed.data.tasks);
        setLogs(parsed.data.logs);
      }
    };

    browser.storage.onChanged.addListener(handleStorageChanged);
    return () => {
      cancelled = true;
      browser.storage.onChanged.removeListener(handleStorageChanged);
    };
  }, []);

  return { loading, tasks, logs, refresh };
}

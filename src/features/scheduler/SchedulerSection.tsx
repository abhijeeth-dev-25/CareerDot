import { useMemo, useState } from 'react';
import { CalendarClock, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import {
  createScheduleClient,
  deleteScheduleClient,
  runScheduleNowClient,
  toggleScheduleClient,
  updateScheduleClient,
} from '@/src/shared/messaging/schedulerClient';
import type { ScheduledTask, ScheduledTaskKind } from '@/src/shared/storage';
import {
  Button,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  LoadingState,
  Select,
  StatusIndicator,
  Switch,
} from '@/src/shared/ui';
import {
  TASK_KIND_LABELS,
  computeNextOccurrence,
  formatLocalDateTime,
  formatRepeatSummary,
} from './recurrence';

const WEEKDAY_OPTIONS = [
  { value: 0, short: 'Sun', label: 'Sunday' },
  { value: 1, short: 'Mon', label: 'Monday' },
  { value: 2, short: 'Tue', label: 'Tuesday' },
  { value: 3, short: 'Wed', label: 'Wednesday' },
  { value: 4, short: 'Thu', label: 'Thursday' },
  { value: 5, short: 'Fri', label: 'Friday' },
  { value: 6, short: 'Sat', label: 'Saturday' },
] as const;

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, i) => {
  const val = String(i).padStart(2, '0');
  return { value: val, label: val };
});

const MINUTE_OPTIONS = Array.from({ length: 60 }, (_, i) => {
  const val = String(i).padStart(2, '0');
  return { value: val, label: val };
});

const KIND_OPTIONS: Array<{ value: ScheduledTaskKind; label: string }> = [
  { value: 'profile_review', label: TASK_KIND_LABELS.profile_review },
  { value: 'job_search', label: TASK_KIND_LABELS.job_search },
  { value: 'follow_up', label: TASK_KIND_LABELS.follow_up },
  { value: 'custom', label: TASK_KIND_LABELS.custom },
];

export interface SchedulerSectionProps {
  loading: boolean;
  tasks: ScheduledTask[];
  onChanged: () => Promise<void>;
}

interface ScheduleFormState {
  editingId: string | null;
  name: string;
  kind: ScheduledTaskKind;
  hour: string;
  minute: string;
  weekdays: number[];
  enabled: boolean;
  notificationsEnabled: boolean;
}

function createDefaultForm(): ScheduleFormState {
  return {
    editingId: null,
    name: '',
    kind: 'profile_review',
    hour: '09',
    minute: '00',
    weekdays: [1, 2, 3, 4, 5],
    enabled: true,
    notificationsEnabled: true,
  };
}

export function SchedulerSection({ loading, tasks, onChanged }: SchedulerSectionProps) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState<ScheduleFormState>(createDefaultForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ScheduledTask | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(
    null,
  );

  const openCreate = () => {
    setForm(createDefaultForm());
    setFormError(null);
    setDialogOpen(true);
  };

  const openEdit = (task: ScheduledTask) => {
    const [hour = '09', minute = '00'] = task.timeOfDay.split(':');
    setForm({
      editingId: task.id,
      name: task.name,
      kind: task.kind,
      hour,
      minute,
      weekdays: [...task.weekdays],
      enabled: task.enabled,
      notificationsEnabled: task.notificationsEnabled,
    });
    setFormError(null);
    setDialogOpen(true);
  };

  const toggleWeekday = (day: number) => {
    setForm((prev) => {
      const exists = prev.weekdays.includes(day);
      const next = exists
        ? prev.weekdays.filter((d) => d !== day)
        : [...prev.weekdays, day].sort((a, b) => a - b);
      return { ...prev, weekdays: next };
    });
  };

  const nextPreview = useMemo(() => {
    const timeOfDay = `${form.hour}:${form.minute}`;
    return computeNextOccurrence({ weekdays: form.weekdays, timeOfDay }, new Date());
  }, [form.hour, form.minute, form.weekdays]);

  const handleSave = async () => {
    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setFormError('Please enter a schedule name.');
      return;
    }
    if (form.weekdays.length === 0) {
      setFormError('Select at least one day of the week.');
      return;
    }

    setFormError(null);
    setSaving(true);
    const payload = {
      name: trimmedName,
      kind: form.kind,
      timeOfDay: `${form.hour}:${form.minute}`,
      weekdays: form.weekdays,
      enabled: form.enabled,
      notificationsEnabled: form.notificationsEnabled,
    };

    const result = form.editingId
      ? await updateScheduleClient({ id: form.editingId, ...payload })
      : await createScheduleClient(payload);

    setSaving(false);
    if (!result.ok) {
      setFormError(result.error);
      return;
    }

    setDialogOpen(false);
    setFeedback({
      kind: 'success',
      message: form.editingId
        ? `Updated "${result.data.name}".`
        : `Created schedule "${result.data.name}".`,
    });
    await onChanged();
  };

  const handleToggle = async (task: ScheduledTask, nextEnabled: boolean) => {
    setBusyTaskId(task.id);
    setFeedback(null);
    const result = await toggleScheduleClient(task.id, nextEnabled);
    setBusyTaskId(null);
    if (!result.ok) {
      setFeedback({ kind: 'error', message: result.error });
      return;
    }
    await onChanged();
  };

  const handleRunNow = async (task: ScheduledTask) => {
    setBusyTaskId(task.id);
    setFeedback(null);
    const result = await runScheduleNowClient(task.id);
    setBusyTaskId(null);
    if (!result.ok) {
      setFeedback({ kind: 'error', message: result.error });
      return;
    }
    if (result.data.executed) {
      setFeedback({
        kind: result.data.status === 'failed' ? 'error' : 'success',
        message:
          result.data.status === 'failed'
            ? (result.data.reason ?? `Run failed for "${task.name}".`)
            : `Ran "${task.name}" (${result.data.reason ?? 'completed'}).`,
      });
    } else {
      setFeedback({ kind: 'error', message: result.data.reason ?? 'Execution skipped.' });
    }
    await onChanged();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyTaskId(deleteTarget.id);
    const result = await deleteScheduleClient(deleteTarget.id);
    setBusyTaskId(null);
    const deletedName = deleteTarget.name;
    setDeleteTarget(null);

    if (!result.ok) {
      setFeedback({ kind: 'error', message: result.error });
      return;
    }
    setFeedback({ kind: 'success', message: `Deleted "${deletedName}".` });
    await onChanged();
  };

  if (loading) {
    return <LoadingState label="Loading schedules…" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--text-secondary)]">
          Local Chrome alarms fire reminders when your browser is open and recover missed runs
          within your grace window.
        </p>
        <Button
          size="sm"
          variant="primary"
          leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={openCreate}
        >
          New Schedule
        </Button>
      </div>

      {feedback && (
        <div
          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5"
          aria-live="polite"
          data-testid="scheduler-feedback"
        >
          <StatusIndicator
            tone={feedback.kind === 'success' ? 'success' : 'danger'}
            label={feedback.message}
          />
        </div>
      )}

      {tasks.length === 0 ? (
        <EmptyState
          icon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}
          title="No schedules configured"
          description="Create recurring reminders for profile reviews, job searches, and application follow-ups."
          action={
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={openCreate}
            >
              Create First Schedule
            </Button>
          }
        />
      ) : (
        <ul
          className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
          data-testid="schedule-list"
        >
          {tasks.map((task) => {
            const next = task.enabled ? computeNextOccurrence(task, new Date()) : null;
            const isBusy = busyTaskId === task.id;
            return (
              <li
                key={task.id}
                className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5"
              >
                <div className="flex min-w-0 items-center gap-4">
                  <span
                    className={`tabular-nums font-mono text-xl font-semibold tracking-tight ${
                      task.enabled ? 'text-[var(--text-primary)]' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {task.timeOfDay}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                        {task.name}
                      </p>
                      <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                        {TASK_KIND_LABELS[task.kind]}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                      {formatRepeatSummary(task.weekdays)}
                      {next ? ` · Next: ${formatLocalDateTime(next)}` : ' · Paused'}
                    </p>
                    {task.enabled && task.alarmSyncError && (
                      <div className="mt-1">
                        <StatusIndicator
                          tone="danger"
                          label={`Alarm registration failed: ${task.alarmSyncError}`}
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Play className="h-3 w-3" aria-hidden="true" />}
                    disabled={isBusy}
                    onClick={() => {
                      void handleRunNow(task);
                    }}
                  >
                    Run Now
                  </Button>
                  <IconButton
                    aria-label={`Edit ${task.name}`}
                    size="sm"
                    disabled={isBusy}
                    onClick={() => {
                      openEdit(task);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    aria-label={`Delete ${task.name}`}
                    size="sm"
                    disabled={isBusy}
                    onClick={() => {
                      setDeleteTarget(task);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </IconButton>
                  <Switch
                    label={`Enable ${task.name}`}
                    hideLabel
                    checked={task.enabled}
                    disabled={isBusy}
                    onCheckedChange={(checked) => {
                      void handleToggle(task, checked);
                    }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <Dialog
        open={dialogOpen}
        onClose={() => {
          if (!saving) {
            setDialogOpen(false);
          }
        }}
        title={form.editingId ? 'Edit Schedule' : 'New Schedule'}
        description="Configure a local recurring reminder"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={saving}
              onClick={() => {
                setDialogOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={saving}
              onClick={() => {
                void handleSave();
              }}
            >
              Save Schedule
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Task name"
            placeholder="e.g., Morning Profile Check-in"
            value={form.name}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, name: e.target.value }));
            }}
          />

          <Select
            label="Reminder type"
            value={form.kind}
            options={KIND_OPTIONS}
            onChange={(e) => {
              setForm((prev) => ({ ...prev, kind: e.target.value as ScheduledTaskKind }));
            }}
          />

          <div>
            <p className="mb-1.5 text-xs font-medium text-[var(--text-primary)]">
              Time (24-hour local)
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Select
                label="Hour"
                value={form.hour}
                options={HOUR_OPTIONS}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, hour: e.target.value }));
                }}
              />
              <Select
                label="Minute"
                value={form.minute}
                options={MINUTE_OPTIONS}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, minute: e.target.value }));
                }}
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--text-primary)]">Repeat</span>
              <div className="flex gap-2 text-[11px]">
                <button
                  type="button"
                  className="text-[var(--brand-accent)] hover:underline"
                  onClick={() => {
                    setForm((prev) => ({ ...prev, weekdays: [0, 1, 2, 3, 4, 5, 6] }));
                  }}
                >
                  Every day
                </button>
                <button
                  type="button"
                  className="text-[var(--brand-accent)] hover:underline"
                  onClick={() => {
                    setForm((prev) => ({ ...prev, weekdays: [1, 2, 3, 4, 5] }));
                  }}
                >
                  Weekdays
                </button>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-1" role="group" aria-label="Repeat weekdays">
              {WEEKDAY_OPTIONS.map((day) => {
                const selected = form.weekdays.includes(day.value);
                return (
                  <button
                    key={day.value}
                    type="button"
                    aria-label={day.label}
                    aria-pressed={selected}
                    onClick={() => {
                      toggleWeekday(day.value);
                    }}
                    className={`cd-transition rounded-md border py-1.5 text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] ${
                      selected
                        ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-canvas)]'
                        : 'border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    {day.short}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] p-3">
            <Switch
              label="Enable schedule"
              checked={form.enabled}
              onCheckedChange={(checked) => {
                setForm((prev) => ({ ...prev, enabled: checked }));
              }}
            />
            <Switch
              label="Show desktop notification"
              checked={form.notificationsEnabled}
              onCheckedChange={(checked) => {
                setForm((prev) => ({ ...prev, notificationsEnabled: checked }));
              }}
            />
          </div>

          <div className="text-xs text-[var(--text-secondary)]" data-testid="schedule-preview">
            {form.enabled && nextPreview
              ? `Next scheduled run: ${formatLocalDateTime(nextPreview)}`
              : !form.enabled
                ? 'Schedule is paused until enabled.'
                : 'Select at least one day to preview next run.'}
          </div>

          {formError && (
            <p className="text-xs font-medium text-[var(--status-danger-fg)]" role="alert">
              {formError}
            </p>
          )}
        </div>
      </Dialog>

      <Dialog
        open={deleteTarget !== null}
        onClose={() => {
          setDeleteTarget(null);
        }}
        title="Delete Schedule?"
        description={deleteTarget ? `Remove "${deleteTarget.name}"` : undefined}
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setDeleteTarget(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                void handleConfirmDelete();
              }}
            >
              Confirm Delete
            </Button>
          </>
        }
      >
        <p className="text-xs">
          This removes the schedule and clears its pending Chrome alarm. Past activity logs are
          preserved.
        </p>
      </Dialog>
    </div>
  );
}

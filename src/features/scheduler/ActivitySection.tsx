import { useMemo, useState } from 'react';
import { History } from 'lucide-react';
import type { ExecutionLog, ExecutionStatus } from '@/src/shared/storage';
import {
  EmptyState,
  LoadingState,
  SegmentedControl,
  StatusIndicator,
  type StatusTone,
} from '@/src/shared/ui';
import { formatLocalDateTime } from './recurrence';

type ActivityFilter = 'all' | 'succeeded' | 'missed' | 'failed';

const STATUS_TONE: Record<ExecutionStatus, StatusTone> = {
  succeeded: 'success',
  failed: 'danger',
  missed: 'danger',
  uncertain: 'warning',
  running: 'info',
  pending: 'neutral',
};

const STATUS_LABEL: Record<ExecutionStatus, string> = {
  succeeded: 'Succeeded',
  failed: 'Failed',
  missed: 'Missed',
  uncertain: 'Uncertain',
  running: 'Running',
  pending: 'Pending',
};

const TRIGGER_LABEL = {
  scheduled: 'Scheduled',
  manual: 'Manual',
  recovery: 'Recovery',
} as const;

export interface ActivitySectionProps {
  loading: boolean;
  logs: ExecutionLog[];
}

export function ActivitySection({ loading, logs }: ActivitySectionProps) {
  const [filter, setFilter] = useState<ActivityFilter>('all');

  const sortedAndFiltered = useMemo(() => {
    const ordered = [...logs].reverse();
    if (filter === 'all') {
      return ordered;
    }
    if (filter === 'failed') {
      return ordered.filter((l) => l.status === 'failed' || l.status === 'uncertain');
    }
    return ordered.filter((l) => l.status === filter);
  }, [logs, filter]);

  if (loading) {
    return <LoadingState label="Loading activity history…" />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-[var(--text-secondary)]">
          Showing {sortedAndFiltered.length} of {logs.length} recorded reminder events (max 200
          retained).
        </p>
        <SegmentedControl<ActivityFilter>
          label="Filter activity"
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'succeeded', label: 'Succeeded' },
            { value: 'missed', label: 'Missed' },
            { value: 'failed', label: 'Issues' },
          ]}
        />
      </div>

      {sortedAndFiltered.length === 0 ? (
        <EmptyState
          icon={<History className="h-4 w-4" aria-hidden="true" />}
          title={logs.length === 0 ? 'No recent activity' : 'No matching activity'}
          description={
            logs.length === 0
              ? 'Scheduled reminders and manual Run Now executions will appear here.'
              : 'Try switching the status filter above to view other events.'
          }
        />
      ) : (
        <ul
          className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
          data-testid="activity-log-list"
        >
          {sortedAndFiltered.map((log) => (
            <li
              key={log.id}
              className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-xs"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                    {log.taskName}
                  </span>
                  <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                    {TRIGGER_LABEL[log.triggerSource]}
                  </span>
                </div>
                {log.message && <p className="text-[var(--text-secondary)]">{log.message}</p>}
                <p className="tabular-nums font-mono text-[11px] text-[var(--text-secondary)]">
                  {formatLocalDateTime(new Date(log.startedAt))}
                </p>
              </div>
              <StatusIndicator tone={STATUS_TONE[log.status]} label={STATUS_LABEL[log.status]} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

import type {
  ApplicationEvent,
  ApplicationRecord,
  ApplicationStatus,
  JobOpportunity,
} from '@/src/shared/storage';

export const SUBMITTED_APPLICATION_STATUSES = new Set<ApplicationStatus>([
  'applied',
  'assessment',
  'interview',
  'offer',
]);

export const ACTIVE_APPLICATION_STATUSES = new Set<ApplicationStatus>([
  'preparing',
  'applied',
  'assessment',
  'interview',
]);

export const CLOSED_APPLICATION_STATUSES = new Set<ApplicationStatus>([
  'offer',
  'rejected',
  'withdrawn',
]);

export interface ActionableApplicationEvent {
  applicationId: string;
  jobId: string;
  jobTitle: string;
  company: string;
  event: ApplicationEvent;
  overdue: boolean;
}

export interface ApplicationStatistics {
  total: number;
  active: number;
  closed: number;
  submitted: number;
  upcomingInterviews: number;
  offers: number;
  rejections: number;
  dueFollowUps: number;
  actionableEvents: ActionableApplicationEvent[];
}

/**
 * Pure derived application statistics computed from persisted records.
 * Preparing applications are never counted as submitted applications.
 */
export function computeApplicationStats(
  applications: readonly ApplicationRecord[],
  jobs: readonly JobOpportunity[],
  now: Date = new Date(),
): ApplicationStatistics {
  const jobMap = new Map(jobs.map((j) => [j.id, j]));
  const nowMs = now.getTime();
  const endOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999,
  ).getTime();

  let active = 0;
  let closed = 0;
  let submitted = 0;
  let upcomingInterviews = 0;
  let offers = 0;
  let rejections = 0;
  let dueFollowUps = 0;
  const actionableEvents: ActionableApplicationEvent[] = [];

  for (const app of applications) {
    if (ACTIVE_APPLICATION_STATUSES.has(app.status)) {
      active += 1;
    } else {
      closed += 1;
    }
    if (app.appliedAt !== undefined || SUBMITTED_APPLICATION_STATUSES.has(app.status)) {
      submitted += 1;
    }
    if (app.status === 'offer') {
      offers += 1;
    } else if (app.status === 'rejected') {
      rejections += 1;
    }

    const job = jobMap.get(app.jobId);
    const jobTitle = job?.title ?? 'Tracked Role';
    const company = job?.company ?? 'Unknown Company';

    for (const ev of app.events) {
      if (ev.status !== 'upcoming') {
        continue;
      }
      const evMs = new Date(ev.scheduledAt).getTime();
      const overdue = evMs < nowMs;
      if (ev.kind === 'interview' && !overdue) {
        upcomingInterviews += 1;
      }
      if (ev.kind === 'follow_up' && evMs <= endOfToday) {
        dueFollowUps += 1;
      }
      actionableEvents.push({
        applicationId: app.id,
        jobId: app.jobId,
        jobTitle,
        company,
        event: ev,
        overdue,
      });
    }
  }

  actionableEvents.sort(
    (a, b) => new Date(a.event.scheduledAt).getTime() - new Date(b.event.scheduledAt).getTime(),
  );

  return {
    total: applications.length,
    active,
    closed,
    submitted,
    upcomingInterviews,
    offers,
    rejections,
    dueFollowUps,
    actionableEvents,
  };
}

/**
 * Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR, including after leading whitespace)
 * and quotes CSV cells.
 */
export function sanitizeCsvCell(raw: string | undefined): string {
  const value = (raw ?? '').replace(/\r?\n/g, ' ');
  const neutralized = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  const escaped = neutralized.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function exportApplicationsCsv(
  applications: readonly ApplicationRecord[],
  jobs: readonly JobOpportunity[],
): string {
  const jobMap = new Map(jobs.map((j) => [j.id, j]));
  const headers = [
    'Application ID',
    'Role',
    'Company',
    'Status',
    'Source',
    'Applied Date',
    'Next Action',
    'Follow-up Date',
    'Job URL',
    'Notes',
    'Updated At',
  ];
  const rows = [headers.map((h) => sanitizeCsvCell(h)).join(',')];

  for (const app of applications) {
    const job = jobMap.get(app.jobId);
    rows.push(
      [
        app.id,
        job?.title ?? '',
        job?.company ?? '',
        app.status,
        app.source,
        app.appliedAt ?? '',
        app.nextAction ?? '',
        app.followUpDate ?? '',
        job?.url ?? '',
        app.notes ?? '',
        app.updatedAt,
      ]
        .map((cell) => sanitizeCsvCell(cell))
        .join(','),
    );
  }

  return rows.join('\n');
}

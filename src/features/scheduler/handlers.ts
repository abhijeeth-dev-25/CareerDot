import type { DashboardSection } from '@/src/shared/navigation/sections';
import type { ScheduledTask, ScheduledTaskKind } from '@/src/shared/storage';

export interface ReminderPayload {
  title: string;
  message: string;
  targetSection: DashboardSection;
}

export type TaskHandler = (task: ScheduledTask) => Promise<ReminderPayload>;

/**
 * Typed registry of local reminder handlers for Phase 04.
 * These handlers only produce local reminder notifications/activity;
 * they never claim third-party profiles were updated or jobs were scraped.
 */
export const TASK_HANDLERS: Record<ScheduledTaskKind, TaskHandler> = {
  profile_review: (task) =>
    Promise.resolve({
      title: `Profile Check-in: ${task.name}`,
      message: 'Time to review your headline, skills, and recent profile snapshots in CareerDot.',
      targetSection: 'profiles',
    }),

  job_search: (task) =>
    Promise.resolve({
      title: `Search Reminder: ${task.name}`,
      message:
        'Search reminder recorded. Open Job Radar to review your saved searches and add opportunities manually.',
      targetSection: 'radar',
    }),

  follow_up: (task) =>
    Promise.resolve({
      title: `Follow-up Reminder: ${task.name}`,
      message: task.applicationId
        ? 'Scheduled application reminder is due. Open Applications to review and record your update.'
        : 'Review pending applications and upcoming follow-up dates in CareerDot.',
      targetSection: 'applications',
    }),

  custom: (task) =>
    Promise.resolve({
      title: `Reminder: ${task.name}`,
      message: 'Scheduled CareerDot reminder is due.',
      targetSection: 'overview',
    }),
};

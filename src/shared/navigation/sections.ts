import { z } from 'zod';

export const DashboardSectionSchema = z.enum([
  'overview',
  'radar',
  'profiles',
  'scheduler',
  'applications',
  'activity',
  'settings',
]);

export type DashboardSection = z.infer<typeof DashboardSectionSchema>;

export type SectionGroup = 'workspace' | 'planning' | 'system';

export interface SectionMeta {
  id: DashboardSection;
  label: string;
  description: string;
  group: SectionGroup;
}

export const DASHBOARD_SECTIONS: ReadonlyArray<SectionMeta> = [
  {
    id: 'overview',
    label: 'Today',
    description: 'Upcoming reminders, active priorities, and quick access to your workspace.',
    group: 'workspace',
  },
  {
    id: 'radar',
    label: 'Job Radar',
    description: 'Saved searches, role matching, and duplicate-free opportunity tracking.',
    group: 'workspace',
  },
  {
    id: 'profiles',
    label: 'Profiles',
    description: 'Naukri profile review, truthful headline drafts, and version history.',
    group: 'workspace',
  },
  {
    id: 'scheduler',
    label: 'Scheduler',
    description: 'Recurring profile check-ins, follow-up reminders, and local schedules.',
    group: 'planning',
  },
  {
    id: 'applications',
    label: 'Applications',
    description: 'Saved roles, application stages, follow-up dates, and notes.',
    group: 'planning',
  },
  {
    id: 'activity',
    label: 'Activity',
    description: 'Recent reminders, profile snapshots, and workspace events.',
    group: 'planning',
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Appearance, privacy guarantees, and workspace diagnostics.',
    group: 'system',
  },
];

/**
 * Parses a URL query string (?section=...) into a valid DashboardSection.
 */
export function parseDashboardSection(search: string): DashboardSection {
  const params = new URLSearchParams(search);
  const candidate = params.get('section');
  const parsed = DashboardSectionSchema.safeParse(candidate);
  return parsed.success ? parsed.data : 'overview';
}

/**
 * Builds an extension URL pointing to the requested Dashboard section.
 */
export function buildDashboardUrl(section: DashboardSection = 'overview'): string {
  const base = browser.runtime.getURL('/dashboard.html');
  return section === 'overview' ? base : `${base}?section=${section}`;
}

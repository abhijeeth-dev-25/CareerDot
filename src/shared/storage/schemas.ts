import { z } from 'zod';
import { ThemePreferenceSchema } from '@/src/shared/theme/theme';

export const CURRENT_SCHEMA_VERSION = 5 as const;
export const BACKUP_FORMAT_ID = 'careerdot-backup' as const;

/** Chrome 114+ chrome.storage.local quota (10 MB). */
export const STORAGE_QUOTA_BYTES = 10 * 1024 * 1024;
/** Conservative per-collection key write guard (2 MB) within the 10 MB total quota. */
export const MAX_RECORD_BYTES = 2 * 1024 * 1024;
/** Maximum accepted JSON backup file size (12 MB, accommodating pretty-printed exports of a full 10 MB workspace). */
export const MAX_IMPORT_FILE_BYTES = 12 * 1024 * 1024;

export const MAX_EXECUTION_LOGS = 200;
export const MAX_PROFILE_SNAPSHOTS = 50;

/**
 * Non-empty trimmed identifier (rejects blank strings).
 */
export const NonEmptyIdSchema = z.string().trim().min(1).max(128);

/**
 * Strict ISO-8601 UTC/offset timestamp.
 */
export const IsoTimestampSchema = z.iso.datetime({ offset: true });

/**
 * Validates HTTP/HTTPS URLs only; rejects javascript:, data:, file:, etc.
 */
export const SafeHttpUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (value) => {
      try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return false;
        }
        if (parsed.username !== '' || parsed.password !== '') {
          return false;
        }
        return true;
      } catch {
        return false;
      }
    },
    { error: 'URL must use http: or https: protocol without embedded credentials.' },
  );

const NonEmptyLabelSchema = z.string().trim().min(1).max(100);
const SkillItemSchema = z.string().trim().min(1).max(64);
const OptionalNoteSchema = z.string().trim().min(1).max(500).optional();

export const SchemaMetaSchema = z.object({
  schemaVersion: z.number().int().min(1),
  installedAt: IsoTimestampSchema,
  lastMigratedAt: IsoTimestampSchema.optional(),
  legacyThemeChecked: z.boolean().optional(),
  workspaceEpoch: z.string().trim().min(1).max(128).optional(),
});
export type SchemaMeta = z.infer<typeof SchemaMetaSchema>;

export const UserSettingsSchema = z.object({
  theme: ThemePreferenceSchema,
  graceWindowMinutes: z.number().int().min(5).max(1440),
  notificationsEnabled: z.boolean(),
  naukriIntegrationEnabled: z.boolean(),
  updatedAt: IsoTimestampSchema,
});
export type UserSettings = z.infer<typeof UserSettingsSchema>;

export const MAX_PROFILE_DRAFTS = 20;
export const MAX_MAINTENANCE_SESSIONS = 100;
export const MAX_VISIBILITY_OBSERVATIONS = 100;

export const ProfileDraftSchema = z.object({
  id: NonEmptyIdSchema,
  name: z.string().trim().min(1).max(80),
  headline: z.string().trim().min(1).max(250),
  summary: z.string().trim().min(1).max(4000),
  skills: z.array(SkillItemSchema).max(50),
  projectHighlights: z.array(z.string().trim().min(1).max(300)).max(15),
  targetRoles: z.array(NonEmptyLabelSchema).max(20),
  preferredLocations: z.array(NonEmptyLabelSchema).max(20),
  experienceYears: z.number().min(0).max(60),
  resumeReference: z.string().trim().min(1).max(200).optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ProfileDraft = z.infer<typeof ProfileDraftSchema>;

export const ProfileSnapshotSourceSchema = z.enum(['manual', 'naukri_confirmed', 'restored']);
export type ProfileSnapshotSource = z.infer<typeof ProfileSnapshotSourceSchema>;

export const ProfileSnapshotSchema = z.object({
  id: NonEmptyIdSchema,
  draftId: NonEmptyIdSchema.optional(),
  draftName: z.string().trim().min(1).max(80).optional(),
  headline: z.string().trim().min(1).max(250).optional(),
  summary: z.string().trim().min(1).max(4000).optional(),
  skills: z.array(SkillItemSchema).max(50).optional(),
  projectHighlights: z.array(z.string().trim().min(1).max(300)).max(15).optional(),
  targetRoles: z.array(NonEmptyLabelSchema).max(20).optional(),
  preferredLocations: z.array(NonEmptyLabelSchema).max(20).optional(),
  experienceYears: z.number().min(0).max(60).optional(),
  resumeReference: z.string().trim().min(1).max(200).optional(),
  source: ProfileSnapshotSourceSchema,
  changedFields: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  note: OptionalNoteSchema,
  createdAt: IsoTimestampSchema,
});
export type ProfileSnapshot = z.infer<typeof ProfileSnapshotSchema>;

export const MaintenanceSessionStatusSchema = z.enum([
  'ready_for_review',
  'review_pending',
  'changes_prepared',
  'confirmed_complete',
  'no_changes_required',
  'cancelled',
  'failed',
]);
export type MaintenanceSessionStatus = z.infer<typeof MaintenanceSessionStatusSchema>;

export const ProfileFieldKeySchema = z.enum([
  'headline',
  'summary',
  'skills',
  'projectHighlights',
  'targetRoles',
  'preferredLocations',
  'experienceYears',
  'resumeReference',
]);
export type ProfileFieldKey = z.infer<typeof ProfileFieldKeySchema>;

export const PreparedProfileDraftSchema = z.object({
  headline: z.string().trim().min(1).max(250),
  summary: z.string().trim().min(1).max(4000),
  skills: z.array(SkillItemSchema).max(50),
  projectHighlights: z.array(z.string().trim().min(1).max(300)).max(15),
  targetRoles: z.array(NonEmptyLabelSchema).max(20),
  preferredLocations: z.array(NonEmptyLabelSchema).max(20),
  experienceYears: z.number().min(0).max(60),
  resumeReference: z.string().trim().min(1).max(200).optional(),
});
export type PreparedProfileDraft = z.infer<typeof PreparedProfileDraftSchema>;

export const MaintenanceSessionSchema = z.object({
  id: NonEmptyIdSchema,
  draftId: NonEmptyIdSchema.optional(),
  draftName: z.string().trim().min(1).max(80).optional(),
  preparedDraft: PreparedProfileDraftSchema.optional(),
  executionKey: z.string().trim().min(1).max(180).optional(),
  triggerSource: z.enum(['scheduled', 'manual', 'recovery']),
  status: MaintenanceSessionStatusSchema,
  confirmedFields: z.array(z.string().trim().min(1).max(64)).max(20),
  note: OptionalNoteSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  completedAt: IsoTimestampSchema.optional(),
});
export type MaintenanceSession = z.infer<typeof MaintenanceSessionSchema>;

export const VisibilityObservationSchema = z.object({
  id: NonEmptyIdSchema,
  observedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD date.'),
  periodLabel: z.string().trim().min(1).max(60),
  searchAppearances: z.number().int().min(0).max(1_000_000).optional(),
  profileViews: z.number().int().min(0).max(1_000_000).optional(),
  recruiterContacts: z.number().int().min(0).max(1_000_000).optional(),
  note: OptionalNoteSchema,
  createdAt: IsoTimestampSchema,
});
export type VisibilityObservation = z.infer<typeof VisibilityObservationSchema>;

function hasUniqueIds(items: readonly { id: string }[]): boolean {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) {
      return false;
    }
    seen.add(item.id);
  }
  return true;
}

export const ProfileCollectionSchema = z
  .object({
    drafts: z.array(ProfileDraftSchema).max(MAX_PROFILE_DRAFTS),
    activeDraftId: NonEmptyIdSchema.nullable(),
    snapshots: z.array(ProfileSnapshotSchema).max(MAX_PROFILE_SNAPSHOTS),
    sessions: z.array(MaintenanceSessionSchema).max(MAX_MAINTENANCE_SESSIONS),
    observations: z.array(VisibilityObservationSchema).max(MAX_VISIBILITY_OBSERVATIONS),
    lastConfirmedRemoteUpdateAt: IsoTimestampSchema.optional(),
  })
  .refine((val) => hasUniqueIds(val.drafts), {
    error: 'Profile drafts must have unique identifiers.',
  })
  .refine((val) => hasUniqueIds(val.snapshots), {
    error: 'Profile snapshots must have unique identifiers.',
  })
  .refine((val) => hasUniqueIds(val.sessions), {
    error: 'Maintenance sessions must have unique identifiers.',
  })
  .refine((val) => hasUniqueIds(val.observations), {
    error: 'Visibility observations must have unique identifiers.',
  })
  .refine(
    (val) => val.activeDraftId === null || val.drafts.some((d) => d.id === val.activeDraftId),
    { error: 'activeDraftId must reference an existing profile draft.' },
  );
export type ProfileCollection = z.infer<typeof ProfileCollectionSchema>;

export const ScheduledTaskKindSchema = z.enum([
  'profile_review',
  'job_search',
  'follow_up',
  'custom',
]);
export type ScheduledTaskKind = z.infer<typeof ScheduledTaskKindSchema>;

export const MissedRunPolicySchema = z.enum(['mark_missed', 'notify_within_grace']);
export type MissedRunPolicy = z.infer<typeof MissedRunPolicySchema>;

export const ExecutionStatusSchema = z.enum([
  'pending',
  'running',
  'succeeded',
  'failed',
  'missed',
  'uncertain',
]);
export type ExecutionStatus = z.infer<typeof ExecutionStatusSchema>;

export const TriggerSourceSchema = z.enum(['scheduled', 'manual', 'recovery']);
export type TriggerSource = z.infer<typeof TriggerSourceSchema>;

export const ScheduledTaskRecurrenceModeSchema = z.enum(['weekly', 'once']);
export type ScheduledTaskRecurrenceMode = z.infer<typeof ScheduledTaskRecurrenceModeSchema>;

export const ScheduledTaskSchema = z
  .object({
    id: NonEmptyIdSchema,
    name: z.string().trim().min(1).max(120),
    kind: ScheduledTaskKindSchema,
    enabled: z.boolean(),
    notificationsEnabled: z.boolean(),
    recurrenceMode: ScheduledTaskRecurrenceModeSchema.default('weekly'),
    runAt: IsoTimestampSchema.optional(),
    applicationId: NonEmptyIdSchema.optional(),
    applicationEventId: NonEmptyIdSchema.optional(),
    weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
    timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm 24-hour time.'),
    missedRunPolicy: MissedRunPolicySchema,
    scheduleRevision: z.number().int().min(1).optional(),
    eligibleAfter: IsoTimestampSchema.optional(),
    lastHandledOccurrenceAt: IsoTimestampSchema.optional(),
    alarmSyncError: z.string().trim().min(1).max(300).optional(),
    lastRunAt: IsoTimestampSchema.optional(),
    lastStatus: ExecutionStatusSchema.optional(),
    createdAt: IsoTimestampSchema,
    updatedAt: IsoTimestampSchema,
  })
  .refine((val) => new Set(val.weekdays).size === val.weekdays.length, {
    error: 'Scheduled task weekdays must be unique.',
  });
export type ScheduledTask = z.infer<typeof ScheduledTaskSchema>;

export const ExecutionLogSchema = z.object({
  id: NonEmptyIdSchema,
  taskId: NonEmptyIdSchema,
  taskName: z.string().trim().min(1).max(120),
  executionKey: z.string().trim().min(1).max(180),
  triggerSource: TriggerSourceSchema,
  scheduledFor: IsoTimestampSchema,
  status: ExecutionStatusSchema,
  startedAt: IsoTimestampSchema,
  finishedAt: IsoTimestampSchema.optional(),
  message: OptionalNoteSchema,
});
export type ExecutionLog = z.infer<typeof ExecutionLogSchema>;

export const MAX_COMPLETED_EXECUTION_KEYS = 500;

export const SchedulerCollectionSchema = z
  .object({
    tasks: z.array(ScheduledTaskSchema).max(100),
    logs: z.array(ExecutionLogSchema).max(MAX_EXECUTION_LOGS),
    completedKeys: z.array(z.string().trim().min(1).max(180)).max(MAX_COMPLETED_EXECUTION_KEYS),
  })
  .refine((val) => hasUniqueIds(val.tasks), {
    error: 'Scheduled tasks must have unique identifiers.',
  })
  .refine((val) => hasUniqueIds(val.logs), {
    error: 'Execution logs must have unique identifiers.',
  });
export type SchedulerCollection = z.infer<typeof SchedulerCollectionSchema>;

export const JobSourceSchema = z.enum([
  'naukri',
  'linkedin',
  'wellfound',
  'indeed',
  'company_career',
  'manual',
  'web',
]);
export type JobSource = z.infer<typeof JobSourceSchema>;

export const WorkArrangementSchema = z.enum(['onsite', 'hybrid', 'remote', 'unknown']);
export type WorkArrangement = z.infer<typeof WorkArrangementSchema>;

export const EmploymentTypeSchema = z.enum([
  'full_time',
  'internship',
  'contract',
  'part_time',
  'unknown',
]);
export type EmploymentType = z.infer<typeof EmploymentTypeSchema>;

export const FresherEligibilitySchema = z.enum([
  'explicit_fresher',
  'explicit_internship',
  'experienced_only',
  'unknown',
]);
export type FresherEligibility = z.infer<typeof FresherEligibilitySchema>;

export const JobLifecycleStatusSchema = z.enum([
  'new',
  'shortlisted',
  'not_interested',
  'archived',
]);
export type JobLifecycleStatus = z.infer<typeof JobLifecycleStatusSchema>;

export const JobAvailabilityStatusSchema = z.enum([
  'unknown',
  'user_confirmed_active',
  'user_confirmed_closed',
  'verified_authorized',
]);
export type JobAvailabilityStatus = z.infer<typeof JobAvailabilityStatusSchema>;

export const RemotePreferenceSchema = z.enum([
  'any',
  'remote_only',
  'hybrid_or_remote',
  'onsite_only',
]);
export type RemotePreference = z.infer<typeof RemotePreferenceSchema>;

export const SavedSearchSchema = z
  .object({
    id: NonEmptyIdSchema,
    name: z.string().trim().min(1).max(120),
    query: z.string().trim().min(1).max(300),
    targetRoles: z.array(NonEmptyLabelSchema).max(20).default([]),
    location: z.string().trim().min(1).max(120).optional(),
    preferredLocations: z.array(NonEmptyLabelSchema).max(20).default([]),
    remotePreference: RemotePreferenceSchema.default('any'),
    employmentTypes: z.array(EmploymentTypeSchema).max(5).default([]),
    requiredSkills: z.array(SkillItemSchema).max(30),
    preferredSkills: z.array(SkillItemSchema).max(30),
    excludedKeywords: z.array(SkillItemSchema).max(30),
    minExperienceYears: z.number().min(0).max(60).optional(),
    maxExperienceYears: z.number().min(0).max(60).optional(),
    fresherOnly: z.boolean().default(false),
    platforms: z.array(JobSourceSchema).max(7).default(['naukri', 'linkedin', 'wellfound']),
    createdAt: IsoTimestampSchema,
    updatedAt: IsoTimestampSchema,
  })
  .refine(
    (val) =>
      val.minExperienceYears === undefined ||
      val.maxExperienceYears === undefined ||
      val.minExperienceYears <= val.maxExperienceYears,
    { error: 'minExperienceYears cannot exceed maxExperienceYears.' },
  );
export type SavedSearch = z.infer<typeof SavedSearchSchema>;

export const JobOpportunitySchema = z
  .object({
    id: NonEmptyIdSchema,
    title: z.string().trim().min(1).max(200),
    company: z.string().trim().min(1).max(160),
    location: z.string().trim().min(1).max(160).optional(),
    workArrangement: WorkArrangementSchema.default('unknown'),
    employmentType: EmploymentTypeSchema.default('unknown'),
    url: SafeHttpUrlSchema,
    canonicalUrl: SafeHttpUrlSchema.optional(),
    sourceJobId: z.string().trim().min(1).max(160).optional(),
    fingerprint: z.string().trim().min(1).max(128),
    source: JobSourceSchema,
    description: z.string().trim().min(1).max(15000).optional(),
    requiredSkills: z.array(SkillItemSchema).max(40).default([]),
    preferredSkills: z.array(SkillItemSchema).max(40).default([]),
    mandatoryQualifications: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
    minExperienceYears: z.number().min(0).max(60).optional(),
    maxExperienceYears: z.number().min(0).max(60).optional(),
    fresherEligibility: FresherEligibilitySchema.default('unknown'),
    fresherEvidenceNote: z.string().trim().min(1).max(300).optional(),
    salaryInfo: z.string().trim().min(1).max(160).optional(),
    postedAt: z.string().trim().min(1).max(60).optional(),
    lastVerifiedAt: IsoTimestampSchema.optional(),
    availabilityStatus: JobAvailabilityStatusSchema.default('unknown'),
    availabilityEvidence: z.string().trim().min(1).max(300).optional(),
    lifecycleStatus: JobLifecycleStatusSchema.default('new'),
    notes: z.string().trim().min(1).max(2000).optional(),
    matchScore: z.number().min(0).max(100).optional(),
    matchExplanation: z.string().trim().min(1).max(1000).optional(),
    savedSearchId: NonEmptyIdSchema.optional(),
    capturedAt: IsoTimestampSchema,
  })
  .refine(
    (val) =>
      val.minExperienceYears === undefined ||
      val.maxExperienceYears === undefined ||
      val.minExperienceYears <= val.maxExperienceYears,
    { error: 'minExperienceYears cannot exceed maxExperienceYears.' },
  );
export type JobOpportunity = z.infer<typeof JobOpportunitySchema>;

export const MAX_SEARCH_REVIEWS = 100;

export const SearchReviewSessionSchema = z.object({
  id: NonEmptyIdSchema,
  executionKey: z.string().trim().min(1).max(180).optional(),
  triggerSource: TriggerSourceSchema,
  savedSearchIds: z.array(NonEmptyIdSchema).max(100),
  status: z.enum(['pending_review', 'completed', 'dismissed']),
  note: OptionalNoteSchema,
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  completedAt: IsoTimestampSchema.optional(),
});
export type SearchReviewSession = z.infer<typeof SearchReviewSessionSchema>;

export const RadarPreferencesSchema = z.object({
  useActiveProfileDraft: z.boolean().default(true),
  targetRoles: z.array(NonEmptyLabelSchema).max(20).default([]),
  skills: z.array(SkillItemSchema).max(50).default([]),
  preferredLocations: z.array(NonEmptyLabelSchema).max(20).default([]),
  mandatoryLocations: z.array(NonEmptyLabelSchema).max(20).default([]),
  experienceYears: z.number().min(0).max(60).optional(),
  preferredEmploymentTypes: z.array(EmploymentTypeSchema).max(5).default([]),
  remotePreference: RemotePreferenceSchema.default('any'),
  fresherEligible: z.boolean().default(true),
  updatedAt: IsoTimestampSchema.optional(),
});
export type RadarPreferences = z.infer<typeof RadarPreferencesSchema>;

export const RadarCollectionSchema = z
  .object({
    savedSearches: z.array(SavedSearchSchema).max(100),
    jobs: z.array(JobOpportunitySchema).max(500),
    searchReviews: z.array(SearchReviewSessionSchema).max(MAX_SEARCH_REVIEWS).default([]),
    preferences: RadarPreferencesSchema.optional(),
  })
  .refine((val) => hasUniqueIds(val.savedSearches), {
    error: 'Saved searches must have unique identifiers.',
  })
  .refine((val) => hasUniqueIds(val.jobs), {
    error: 'Job opportunities must have unique identifiers.',
  })
  .refine((val) => hasUniqueIds(val.searchReviews), {
    error: 'Search review sessions must have unique identifiers.',
  });
export type RadarCollection = z.infer<typeof RadarCollectionSchema>;

export const ApplicationStatusSchema = z.enum([
  'preparing',
  'applied',
  'assessment',
  'interview',
  'offer',
  'rejected',
  'withdrawn',
]);
export type ApplicationStatus = z.infer<typeof ApplicationStatusSchema>;

export const ApplicationSourceSchema = z.enum([
  'job_radar',
  'manual_external',
  'company_career',
  'naukri',
  'linkedin',
  'wellfound',
  'indeed',
  'other',
]);
export type ApplicationSource = z.infer<typeof ApplicationSourceSchema>;

export const ApplicationEventKindSchema = z.enum(['interview', 'follow_up']);
export type ApplicationEventKind = z.infer<typeof ApplicationEventKindSchema>;

export const ApplicationEventStatusSchema = z.enum(['upcoming', 'completed', 'cancelled']);
export type ApplicationEventStatus = z.infer<typeof ApplicationEventStatusSchema>;

export const ApplicationEventSchema = z.object({
  id: NonEmptyIdSchema,
  kind: ApplicationEventKindSchema,
  title: z.string().trim().min(1).max(160),
  scheduledAt: IsoTimestampSchema,
  meetingUrl: SafeHttpUrlSchema.optional(),
  location: z.string().trim().min(1).max(160).optional(),
  notes: z.string().trim().min(1).max(1000).optional(),
  status: ApplicationEventStatusSchema.default('upcoming'),
  reminderTaskId: NonEmptyIdSchema.optional(),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
  completedAt: IsoTimestampSchema.optional(),
});
export type ApplicationEvent = z.infer<typeof ApplicationEventSchema>;

export const ApplicationStatusHistoryEntrySchema = z.object({
  status: ApplicationStatusSchema,
  changedAt: IsoTimestampSchema,
  note: OptionalNoteSchema,
  eventKind: z
    .enum([
      'created',
      'submitted',
      'status_change',
      'recruiter_response',
      'interview',
      'follow_up',
      'outcome',
      'note',
    ])
    .optional(),
});
export type ApplicationStatusHistoryEntry = z.infer<typeof ApplicationStatusHistoryEntrySchema>;

/**
 * References JobOpportunity by jobId only — never duplicates full job descriptions or company records.
 */
export const ApplicationRecordSchema = z.object({
  id: NonEmptyIdSchema,
  jobId: NonEmptyIdSchema,
  status: ApplicationStatusSchema,
  source: ApplicationSourceSchema.default('job_radar'),
  appliedAt: IsoTimestampSchema.optional(),
  profileDraftId: NonEmptyIdSchema.optional(),
  resumeReference: z.string().trim().min(1).max(200).optional(),
  nextAction: z.string().trim().min(1).max(200).optional(),
  followUpDate: IsoTimestampSchema.optional(),
  notes: z.string().trim().min(1).max(4000).optional(),
  statusHistory: z.array(ApplicationStatusHistoryEntrySchema).max(50),
  events: z.array(ApplicationEventSchema).max(50).default([]),
  createdAt: IsoTimestampSchema,
  updatedAt: IsoTimestampSchema,
});
export type ApplicationRecord = z.infer<typeof ApplicationRecordSchema>;

export const TrackerCollectionSchema = z
  .object({
    applications: z.array(ApplicationRecordSchema).max(500),
  })
  .refine((val) => hasUniqueIds(val.applications), {
    error: 'Application records must have unique identifiers.',
  });
export type TrackerCollection = z.infer<typeof TrackerCollectionSchema>;

export const WorkspaceDataSchema = z
  .object({
    settings: UserSettingsSchema,
    profile: ProfileCollectionSchema,
    radar: RadarCollectionSchema,
    scheduler: SchedulerCollectionSchema,
    tracker: TrackerCollectionSchema,
  })
  .superRefine((workspace, ctx) => {
    const jobIds = new Set(workspace.radar.jobs.map((j) => j.id));
    workspace.tracker.applications.forEach((app, index) => {
      if (!jobIds.has(app.jobId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['tracker', 'applications', index, 'jobId'],
          message: `Application "${app.id}" references missing job "${app.jobId}".`,
        });
      }
    });
    const appMap = new Map(workspace.tracker.applications.map((a) => [a.id, a]));
    const taskMap = new Map(workspace.scheduler.tasks.map((t) => [t.id, t]));

    workspace.scheduler.tasks.forEach((task, index) => {
      if (task.applicationEventId && !task.applicationId) {
        ctx.addIssue({
          code: 'custom',
          path: ['scheduler', 'tasks', index, 'applicationEventId'],
          message: `Reminder task "${task.id}" references an event without an applicationId.`,
        });
        return;
      }
      if (task.applicationId) {
        const app = appMap.get(task.applicationId);
        if (!app) {
          ctx.addIssue({
            code: 'custom',
            path: ['scheduler', 'tasks', index, 'applicationId'],
            message: `Reminder task "${task.id}" references missing application "${task.applicationId}".`,
          });
        } else if (task.applicationEventId) {
          const ev = app.events.find((e) => e.id === task.applicationEventId);
          if (!ev) {
            ctx.addIssue({
              code: 'custom',
              path: ['scheduler', 'tasks', index, 'applicationEventId'],
              message: `Reminder task "${task.id}" references missing event "${task.applicationEventId}".`,
            });
          } else if (ev.reminderTaskId !== task.id) {
            ctx.addIssue({
              code: 'custom',
              path: ['scheduler', 'tasks', index, 'applicationEventId'],
              message: `Reminder task "${task.id}" is not owned by event "${task.applicationEventId}".`,
            });
          }
        }
      }
    });

    workspace.tracker.applications.forEach((app, appIndex) => {
      app.events.forEach((ev, evIndex) => {
        if (!ev.reminderTaskId) {
          return;
        }
        const linkedTask = taskMap.get(ev.reminderTaskId);
        if (
          !linkedTask ||
          linkedTask.applicationId !== app.id ||
          linkedTask.applicationEventId !== ev.id
        ) {
          ctx.addIssue({
            code: 'custom',
            path: ['tracker', 'applications', appIndex, 'events', evIndex, 'reminderTaskId'],
            message: `Event "${ev.id}" references unowned or missing reminder task "${ev.reminderTaskId}".`,
          });
        }
      });
    });
  });
export type WorkspaceData = z.infer<typeof WorkspaceDataSchema>;

export const CareerDotBackupV1Schema = z.object({
  format: z.literal(BACKUP_FORMAT_ID),
  schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
  exportedAt: IsoTimestampSchema,
  data: WorkspaceDataSchema,
});
export type CareerDotBackupV1 = z.infer<typeof CareerDotBackupV1Schema>;

/**
 * Creates validated default workspace state for fresh installs or resets.
 */
export function createDefaultWorkspaceData(
  now: Date = new Date(),
  initialTheme: z.infer<typeof ThemePreferenceSchema> = 'system',
): WorkspaceData {
  const iso = now.toISOString();
  return {
    settings: {
      theme: initialTheme,
      graceWindowMinutes: 60,
      notificationsEnabled: true,
      naukriIntegrationEnabled: false,
      updatedAt: iso,
    },
    profile: {
      drafts: [],
      activeDraftId: null,
      snapshots: [],
      sessions: [],
      observations: [],
    },
    radar: {
      savedSearches: [],
      jobs: [],
      searchReviews: [],
    },
    scheduler: {
      tasks: [],
      logs: [],
      completedKeys: [],
    },
    tracker: {
      applications: [],
    },
  };
}

export function createDefaultMeta(
  now: Date = new Date(),
  legacyThemeChecked: boolean = false,
): SchemaMeta {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    installedAt: now.toISOString(),
    legacyThemeChecked,
    workspaceEpoch: crypto.randomUUID(),
  };
}

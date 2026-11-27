import { z } from 'zod';
import { ThemePreferenceSchema } from '@/src/shared/theme/theme';

export const CURRENT_SCHEMA_VERSION = 2 as const;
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
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    },
    { error: 'URL must use http: or https: protocol.' },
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

export const ProfileDraftSchema = z.object({
  id: NonEmptyIdSchema,
  headline: z.string().trim().min(1).max(250),
  summary: z.string().trim().min(1).max(4000),
  skills: z.array(SkillItemSchema).max(50),
  targetRoles: z.array(NonEmptyLabelSchema).max(20),
  experienceYears: z.number().min(0).max(60),
  updatedAt: IsoTimestampSchema,
});
export type ProfileDraft = z.infer<typeof ProfileDraftSchema>;

export const ProfileSnapshotSourceSchema = z.enum(['manual', 'naukri']);
export type ProfileSnapshotSource = z.infer<typeof ProfileSnapshotSourceSchema>;

export const ProfileSnapshotSchema = z.object({
  id: NonEmptyIdSchema,
  headline: z.string().trim().min(1).max(250),
  summary: z.string().trim().min(1).max(4000),
  skills: z.array(SkillItemSchema).max(50),
  targetRoles: z.array(NonEmptyLabelSchema).max(20),
  experienceYears: z.number().min(0).max(60),
  source: ProfileSnapshotSourceSchema,
  note: OptionalNoteSchema,
  createdAt: IsoTimestampSchema,
});
export type ProfileSnapshot = z.infer<typeof ProfileSnapshotSchema>;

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
    draft: ProfileDraftSchema.nullable(),
    snapshots: z.array(ProfileSnapshotSchema).max(MAX_PROFILE_SNAPSHOTS),
  })
  .refine((val) => hasUniqueIds(val.snapshots), {
    error: 'Profile snapshots must have unique identifiers.',
  });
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

export const ScheduledTaskSchema = z
  .object({
    id: NonEmptyIdSchema,
    name: z.string().trim().min(1).max(120),
    kind: ScheduledTaskKindSchema,
    enabled: z.boolean(),
    notificationsEnabled: z.boolean(),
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

export const SavedSearchSchema = z
  .object({
    id: NonEmptyIdSchema,
    name: z.string().trim().min(1).max(120),
    query: z.string().trim().min(1).max(300),
    location: z.string().trim().min(1).max(120).optional(),
    requiredSkills: z.array(SkillItemSchema).max(30),
    preferredSkills: z.array(SkillItemSchema).max(30),
    excludedKeywords: z.array(SkillItemSchema).max(30),
    minExperienceYears: z.number().min(0).max(60).optional(),
    maxExperienceYears: z.number().min(0).max(60).optional(),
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

export const JobSourceSchema = z.enum(['manual', 'naukri', 'web']);
export type JobSource = z.infer<typeof JobSourceSchema>;

export const JobOpportunitySchema = z.object({
  id: NonEmptyIdSchema,
  title: z.string().trim().min(1).max(200),
  company: z.string().trim().min(1).max(160),
  location: z.string().trim().min(1).max(160).optional(),
  url: SafeHttpUrlSchema,
  fingerprint: z.string().trim().min(1).max(128),
  source: JobSourceSchema,
  matchScore: z.number().min(0).max(100).optional(),
  matchExplanation: z.string().trim().min(1).max(1000).optional(),
  savedSearchId: NonEmptyIdSchema.optional(),
  capturedAt: IsoTimestampSchema,
});
export type JobOpportunity = z.infer<typeof JobOpportunitySchema>;

export const RadarCollectionSchema = z
  .object({
    savedSearches: z.array(SavedSearchSchema).max(100),
    jobs: z.array(JobOpportunitySchema).max(500),
  })
  .refine((val) => hasUniqueIds(val.savedSearches), {
    error: 'Saved searches must have unique identifiers.',
  })
  .refine((val) => hasUniqueIds(val.jobs), {
    error: 'Job opportunities must have unique identifiers.',
  });
export type RadarCollection = z.infer<typeof RadarCollectionSchema>;

export const ApplicationStatusSchema = z.enum([
  'saved',
  'applied',
  'interviewing',
  'offer',
  'rejected',
  'withdrawn',
]);
export type ApplicationStatus = z.infer<typeof ApplicationStatusSchema>;

export const ApplicationStatusHistoryEntrySchema = z.object({
  status: ApplicationStatusSchema,
  changedAt: IsoTimestampSchema,
  note: OptionalNoteSchema,
});
export type ApplicationStatusHistoryEntry = z.infer<typeof ApplicationStatusHistoryEntrySchema>;

/**
 * References JobOpportunity by jobId only — never duplicates job title, company, or URL.
 */
export const ApplicationRecordSchema = z.object({
  id: NonEmptyIdSchema,
  jobId: NonEmptyIdSchema,
  status: ApplicationStatusSchema,
  appliedAt: IsoTimestampSchema.optional(),
  followUpDate: IsoTimestampSchema.optional(),
  notes: z.string().trim().min(1).max(4000).optional(),
  statusHistory: z.array(ApplicationStatusHistoryEntrySchema).max(50),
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
      draft: null,
      snapshots: [],
    },
    radar: {
      savedSearches: [],
      jobs: [],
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

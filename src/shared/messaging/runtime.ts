import { z } from 'zod';
import { clearAllCareerDotAlarms } from '@/src/features/scheduler/alarms';
import {
  executeManualRun,
  reconcileAndSyncAlarms,
  recoverAndReconcileScheduler,
} from '@/src/features/scheduler/executor';
import {
  ApplicationEventKindSchema,
  ApplicationEventStatusSchema,
  ApplicationSourceSchema,
  ApplicationStatusSchema,
  CareerDotStorageError,
  EmploymentTypeSchema,
  FresherEligibilitySchema,
  JobAvailabilityStatusSchema,
  JobLifecycleStatusSchema,
  JobSourceSchema,
  MaintenanceSessionStatusSchema,
  NonEmptyIdSchema,
  ProfileSnapshotSourceSchema,
  RemotePreferenceSchema,
  SafeHttpUrlSchema,
  ScheduledTaskKindSchema,
  WorkArrangementSchema,
  type StorageController,
  type StorageErrorCode,
} from '@/src/shared/storage';
import { ThemePreferenceSchema } from '@/src/shared/theme/theme';

const ProfileDraftPayloadSchema = z.object({
  name: z.string().trim().min(1).max(80),
  headline: z.string().trim().min(1).max(250),
  summary: z.string().trim().min(1).max(4000),
  skills: z.array(z.string().trim().min(1).max(64)).max(50),
  projectHighlights: z.array(z.string().trim().min(1).max(300)).max(15),
  targetRoles: z.array(z.string().trim().min(1).max(100)).max(20),
  preferredLocations: z.array(z.string().trim().min(1).max(100)).max(20),
  experienceYears: z.number().min(0).max(60),
  resumeReference: z.string().trim().min(1).max(200).optional(),
});

const VisibilityObservationPayloadSchema = z.object({
  observedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodLabel: z.string().trim().min(1).max(60),
  searchAppearances: z.number().int().min(0).max(1_000_000).optional(),
  profileViews: z.number().int().min(0).max(1_000_000).optional(),
  recruiterContacts: z.number().int().min(0).max(1_000_000).optional(),
  note: z.string().trim().min(1).max(500).optional(),
});

const SchedulePayloadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: ScheduledTaskKindSchema,
  timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  enabled: z.boolean(),
  notificationsEnabled: z.boolean(),
});

const SavedSearchPayloadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  query: z.string().trim().min(1).max(300),
  targetRoles: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  location: z.string().trim().min(1).max(120).optional(),
  preferredLocations: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
  remotePreference: RemotePreferenceSchema.optional(),
  employmentTypes: z.array(EmploymentTypeSchema).max(5).optional(),
  requiredSkills: z.array(z.string().trim().min(1).max(64)).max(30),
  preferredSkills: z.array(z.string().trim().min(1).max(64)).max(30),
  excludedKeywords: z.array(z.string().trim().min(1).max(64)).max(30),
  minExperienceYears: z.number().min(0).max(60).optional(),
  maxExperienceYears: z.number().min(0).max(60).optional(),
  fresherOnly: z.boolean().optional(),
  platforms: z.array(JobSourceSchema).max(7).optional(),
});

const JobOpportunityPayloadSchema = z.object({
  title: z.string().trim().min(1).max(200),
  company: z.string().trim().min(1).max(160),
  url: SafeHttpUrlSchema,
  source: JobSourceSchema.optional(),
  sourceJobId: z.string().trim().min(1).max(160).optional(),
  location: z.string().trim().min(1).max(160).optional(),
  workArrangement: WorkArrangementSchema.optional(),
  employmentType: EmploymentTypeSchema.optional(),
  description: z.string().trim().min(1).max(15000).optional(),
  requiredSkills: z.array(z.string().trim().min(1).max(64)).max(40).optional(),
  preferredSkills: z.array(z.string().trim().min(1).max(64)).max(40).optional(),
  mandatoryQualifications: z.array(z.string().trim().min(1).max(160)).max(20).optional(),
  minExperienceYears: z.number().min(0).max(60).optional(),
  maxExperienceYears: z.number().min(0).max(60).optional(),
  fresherEligibility: FresherEligibilitySchema.optional(),
  fresherEvidenceNote: z.string().trim().min(1).max(300).optional(),
  salaryInfo: z.string().trim().min(1).max(160).optional(),
  postedAt: z.string().trim().min(1).max(60).optional(),
  notes: z.string().trim().min(1).max(2000).optional(),
  savedSearchId: NonEmptyIdSchema.optional(),
});

const UpdateJobOpportunityPayloadSchema = z.object({
  id: NonEmptyIdSchema,
  title: z.string().trim().min(1).max(200).optional(),
  company: z.string().trim().min(1).max(160).optional(),
  location: z.string().trim().min(1).max(160).optional(),
  workArrangement: WorkArrangementSchema.optional(),
  employmentType: EmploymentTypeSchema.optional(),
  description: z.string().trim().min(1).max(15000).optional(),
  requiredSkills: z.array(z.string().trim().min(1).max(64)).max(40).optional(),
  preferredSkills: z.array(z.string().trim().min(1).max(64)).max(40).optional(),
  mandatoryQualifications: z.array(z.string().trim().min(1).max(160)).max(20).optional(),
  minExperienceYears: z.number().min(0).max(60).optional(),
  maxExperienceYears: z.number().min(0).max(60).optional(),
  fresherEligibility: FresherEligibilitySchema.optional(),
  fresherEvidenceNote: z.string().trim().min(1).max(300).optional(),
  salaryInfo: z.string().trim().min(1).max(160).optional(),
  postedAt: z.string().trim().min(1).max(60).optional(),
  lifecycleStatus: JobLifecycleStatusSchema.optional(),
  availabilityStatus: JobAvailabilityStatusSchema.optional(),
  availabilityEvidence: z.string().trim().min(1).max(300).optional(),
  notes: z.string().trim().min(1).max(2000).optional(),
});

const RadarPreferencesPayloadSchema = z.object({
  useActiveProfileDraft: z.boolean(),
  targetRoles: z.array(z.string().trim().min(1).max(100)).max(20),
  skills: z.array(z.string().trim().min(1).max(64)).max(50),
  preferredLocations: z.array(z.string().trim().min(1).max(100)).max(20),
  mandatoryLocations: z.array(z.string().trim().min(1).max(100)).max(20),
  experienceYears: z.number().min(0).max(60).optional(),
  preferredEmploymentTypes: z.array(EmploymentTypeSchema).max(5),
  remotePreference: RemotePreferenceSchema,
  fresherEligible: z.boolean(),
});

const CreateApplicationPayloadSchema = z.object({
  jobId: NonEmptyIdSchema,
  status: ApplicationStatusSchema.optional(),
  source: ApplicationSourceSchema.optional(),
  appliedAt: z.string().trim().min(1).max(60).optional(),
  profileDraftId: NonEmptyIdSchema.optional(),
  resumeReference: z.string().trim().min(1).max(200).optional(),
  nextAction: z.string().trim().min(1).max(200).optional(),
  followUpDate: z.string().trim().min(1).max(60).optional(),
  notes: z.string().trim().min(1).max(4000).optional(),
  allowDuplicateAttempt: z.boolean().optional(),
});

const UpdateApplicationPayloadSchema = z.object({
  id: NonEmptyIdSchema,
  status: ApplicationStatusSchema.optional(),
  source: ApplicationSourceSchema.optional(),
  appliedAt: z.string().trim().min(1).max(60).optional(),
  profileDraftId: NonEmptyIdSchema.optional(),
  resumeReference: z.string().trim().max(200).optional(),
  nextAction: z.string().trim().max(200).optional(),
  followUpDate: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(4000).optional(),
  statusNote: z.string().trim().min(1).max(500).optional(),
});

const AddApplicationEventPayloadSchema = z.object({
  applicationId: NonEmptyIdSchema,
  kind: ApplicationEventKindSchema,
  title: z.string().trim().min(1).max(160),
  scheduledAt: z.string().trim().min(1).max(60),
  meetingUrl: SafeHttpUrlSchema.optional(),
  location: z.string().trim().min(1).max(160).optional(),
  notes: z.string().trim().min(1).max(1000).optional(),
  createReminder: z.boolean().optional(),
  reminderAt: z.string().trim().min(1).max(60).optional(),
  notificationsEnabled: z.boolean().optional(),
});

const UpdateApplicationEventPayloadSchema = z.object({
  applicationId: NonEmptyIdSchema,
  eventId: NonEmptyIdSchema,
  title: z.string().trim().min(1).max(160).optional(),
  scheduledAt: z.string().trim().min(1).max(60).optional(),
  meetingUrl: SafeHttpUrlSchema.optional(),
  location: z.string().trim().min(1).max(160).optional(),
  notes: z.string().trim().min(1).max(1000).optional(),
  status: ApplicationEventStatusSchema.optional(),
});

export const RuntimeRequestSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('PING') }),
  z.object({
    type: z.literal('STORAGE_INIT'),
    payload: z
      .object({
        legacyTheme: ThemePreferenceSchema.optional(),
        checkLegacyTheme: z.boolean().optional(),
      })
      .optional(),
  }),
  z.object({ type: z.literal('STORAGE_GET_SETTINGS') }),
  z.object({
    type: z.literal('STORAGE_SET_THEME'),
    payload: z.object({
      theme: ThemePreferenceSchema,
    }),
  }),
  z.object({ type: z.literal('STORAGE_GET_USAGE') }),
  z.object({ type: z.literal('STORAGE_EXPORT_BACKUP') }),
  z.object({
    type: z.literal('STORAGE_IMPORT_BACKUP'),
    payload: z.object({
      rawJson: z.string().min(1),
    }),
  }),
  z.object({ type: z.literal('STORAGE_RESET_WORKSPACE') }),
  z.object({ type: z.literal('SCHEDULER_GET_STATE') }),
  z.object({
    type: z.literal('SCHEDULER_CREATE_TASK'),
    payload: SchedulePayloadSchema,
  }),
  z.object({
    type: z.literal('SCHEDULER_UPDATE_TASK'),
    payload: SchedulePayloadSchema.extend({ id: NonEmptyIdSchema }),
  }),
  z.object({
    type: z.literal('SCHEDULER_TOGGLE_TASK'),
    payload: z.object({ taskId: NonEmptyIdSchema, enabled: z.boolean() }),
  }),
  z.object({
    type: z.literal('SCHEDULER_DELETE_TASK'),
    payload: z.object({ taskId: NonEmptyIdSchema }),
  }),
  z.object({
    type: z.literal('SCHEDULER_RUN_NOW'),
    payload: z.object({ taskId: NonEmptyIdSchema }),
  }),
  z.object({ type: z.literal('SCHEDULER_RECONCILE') }),
  z.object({ type: z.literal('PROFILE_GET_STATE') }),
  z.object({
    type: z.literal('PROFILE_CREATE_DRAFT'),
    payload: ProfileDraftPayloadSchema,
  }),
  z.object({
    type: z.literal('PROFILE_UPDATE_DRAFT'),
    payload: ProfileDraftPayloadSchema.extend({ id: NonEmptyIdSchema }),
  }),
  z.object({
    type: z.literal('PROFILE_DUPLICATE_DRAFT'),
    payload: z.object({ draftId: NonEmptyIdSchema }),
  }),
  z.object({
    type: z.literal('PROFILE_DELETE_DRAFT'),
    payload: z.object({ draftId: NonEmptyIdSchema }),
  }),
  z.object({
    type: z.literal('PROFILE_SELECT_DRAFT'),
    payload: z.object({ draftId: NonEmptyIdSchema }),
  }),
  z.object({
    type: z.literal('PROFILE_CREATE_SNAPSHOT'),
    payload: z.object({
      draftId: NonEmptyIdSchema,
      source: ProfileSnapshotSourceSchema.optional(),
      note: z.string().trim().min(1).max(500).optional(),
    }),
  }),
  z.object({
    type: z.literal('PROFILE_RESTORE_SNAPSHOT'),
    payload: z.object({ snapshotId: NonEmptyIdSchema }),
  }),
  z.object({
    type: z.literal('PROFILE_START_SESSION'),
    payload: z
      .object({
        draftId: NonEmptyIdSchema.optional(),
      })
      .optional(),
  }),
  z.object({
    type: z.literal('PROFILE_UPDATE_SESSION'),
    payload: z.object({
      sessionId: NonEmptyIdSchema,
      status: MaintenanceSessionStatusSchema,
      confirmedFields: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
      note: z.string().trim().min(1).max(500).optional(),
    }),
  }),
  z.object({
    type: z.literal('PROFILE_ADD_OBSERVATION'),
    payload: VisibilityObservationPayloadSchema,
  }),
  z.object({ type: z.literal('RADAR_GET_STATE') }),
  z.object({
    type: z.literal('RADAR_CREATE_SEARCH'),
    payload: SavedSearchPayloadSchema,
  }),
  z.object({
    type: z.literal('RADAR_UPDATE_SEARCH'),
    payload: SavedSearchPayloadSchema.extend({ id: NonEmptyIdSchema }),
  }),
  z.object({
    type: z.literal('RADAR_DUPLICATE_SEARCH'),
    payload: z.object({ searchId: NonEmptyIdSchema }),
  }),
  z.object({
    type: z.literal('RADAR_DELETE_SEARCH'),
    payload: z.object({ searchId: NonEmptyIdSchema }),
  }),
  z.object({
    type: z.literal('RADAR_CREATE_JOB'),
    payload: z.object({
      job: JobOpportunityPayloadSchema,
      allowPossibleDuplicate: z.boolean().optional(),
    }),
  }),
  z.object({
    type: z.literal('RADAR_UPDATE_JOB'),
    payload: UpdateJobOpportunityPayloadSchema,
  }),
  z.object({
    type: z.literal('RADAR_DELETE_JOB'),
    payload: z.object({ jobId: NonEmptyIdSchema }),
  }),
  z.object({
    type: z.literal('RADAR_IMPORT_JOBS'),
    payload: z.object({
      items: z.array(JobOpportunityPayloadSchema).max(100),
    }),
  }),
  z.object({
    type: z.literal('RADAR_UPDATE_PREFERENCES'),
    payload: RadarPreferencesPayloadSchema,
  }),
  z.object({
    type: z.literal('RADAR_UPDATE_REVIEW'),
    payload: z.object({
      reviewId: NonEmptyIdSchema,
      status: z.enum(['completed', 'dismissed']),
      note: z.string().trim().min(1).max(500).optional(),
    }),
  }),
  z.object({ type: z.literal('APPLICATION_GET_STATE') }),
  z.object({
    type: z.literal('APPLICATION_CREATE'),
    payload: CreateApplicationPayloadSchema,
  }),
  z.object({
    type: z.literal('APPLICATION_UPDATE'),
    payload: UpdateApplicationPayloadSchema,
  }),
  z.object({
    type: z.literal('APPLICATION_ADD_NOTE'),
    payload: z.object({
      applicationId: NonEmptyIdSchema,
      eventKind: z.enum(['recruiter_response', 'note']),
      note: z.string().trim().min(1).max(500),
    }),
  }),
  z.object({
    type: z.literal('APPLICATION_ADD_EVENT'),
    payload: AddApplicationEventPayloadSchema,
  }),
  z.object({
    type: z.literal('APPLICATION_UPDATE_EVENT'),
    payload: UpdateApplicationEventPayloadSchema,
  }),
  z.object({
    type: z.literal('APPLICATION_DELETE'),
    payload: z.object({ applicationId: NonEmptyIdSchema }),
  }),
]);

export type RuntimeRequest = z.infer<typeof RuntimeRequestSchema>;

export interface RuntimeSenderInfo {
  id?: string | undefined;
  url?: string | undefined;
}

export type RuntimeErrorResult = {
  ok: false;
  error: string;
  code?: StorageErrorCode | undefined;
};

export type RuntimeSuccessResult<T = unknown> = {
  ok: true;
  data: T;
};

const ALLOWED_EXTENSION_PATHS = new Set(['/popup.html', '/dashboard.html']);

/**
 * Verifies sender identity:
 * - Fail-closed if sender.id is missing or does not match runtimeId.
 * - All STORAGE_* operations (reads, exports, and mutations) require sender.url
 *   to originate from an explicit CareerDot extension page (/popup.html or /dashboard.html).
 */
export function isAuthorizedRuntimeSender(
  sender: RuntimeSenderInfo | undefined,
  runtimeId: string,
  extensionBaseUrl: string,
  messageType?: RuntimeRequest['type'],
): boolean {
  if (!sender?.id || sender.id !== runtimeId) {
    return false;
  }

  if (
    messageType &&
    (messageType.startsWith('STORAGE_') ||
      messageType.startsWith('SCHEDULER_') ||
      messageType.startsWith('PROFILE_') ||
      messageType.startsWith('RADAR_') ||
      messageType.startsWith('APPLICATION_'))
  ) {
    if (!sender.url) {
      return false;
    }
    try {
      const base = new URL(extensionBaseUrl);
      const actual = new URL(sender.url);
      if (actual.origin !== base.origin || !ALLOWED_EXTENSION_PATHS.has(actual.pathname)) {
        return false;
      }
    } catch {
      return false;
    }
  }

  return true;
}

/**
 * Validates and dispatches an incoming MV3 runtime message to the StorageController.
 */
export async function handleRuntimeMessage(
  rawMessage: unknown,
  sender: RuntimeSenderInfo | undefined,
  runtimeId: string,
  extensionBaseUrl: string,
  extensionVersion: string,
  controller: StorageController,
  now: Date = new Date(),
): Promise<unknown> {
  if (!isAuthorizedRuntimeSender(sender, runtimeId, extensionBaseUrl)) {
    return {
      ok: false,
      error: 'Unauthorized message sender.',
      code: 'UNAUTHORIZED',
    } satisfies RuntimeErrorResult;
  }

  const parsed = RuntimeRequestSchema.safeParse(rawMessage);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Unsupported or malformed runtime message.',
      code: 'VALIDATION_FAILED',
    } satisfies RuntimeErrorResult;
  }

  const request = parsed.data;
  if (!isAuthorizedRuntimeSender(sender, runtimeId, extensionBaseUrl, request.type)) {
    return {
      ok: false,
      error: 'Privileged operation requires an extension page sender.',
      code: 'UNAUTHORIZED',
    } satisfies RuntimeErrorResult;
  }

  try {
    switch (request.type) {
      case 'PING':
        return {
          ok: true,
          type: 'PONG',
          version: extensionVersion,
          timestamp: now.toISOString(),
        };
      case 'STORAGE_INIT': {
        const result = await controller.initialize(
          request.payload?.legacyTheme,
          now,
          request.payload?.checkLegacyTheme,
        );
        return { ok: true, data: result };
      }
      case 'STORAGE_GET_SETTINGS': {
        const settings = await controller.getSettings();
        return { ok: true, data: settings };
      }
      case 'STORAGE_SET_THEME': {
        const settings = await controller.setTheme(request.payload.theme, now);
        return { ok: true, data: settings };
      }
      case 'STORAGE_GET_USAGE': {
        const usage = await controller.getUsage();
        return { ok: true, data: usage };
      }
      case 'STORAGE_EXPORT_BACKUP': {
        const bundle = await controller.exportBackup(now);
        return { ok: true, data: bundle };
      }
      case 'STORAGE_IMPORT_BACKUP': {
        const imported = await controller.importBackup(request.payload.rawJson, now);
        await reconcileAndSyncAlarms(controller, now);
        return { ok: true, data: imported };
      }
      case 'STORAGE_RESET_WORKSPACE': {
        const settings = await controller.resetWorkspace(now);
        await clearAllCareerDotAlarms();
        return { ok: true, data: settings };
      }
      case 'SCHEDULER_GET_STATE': {
        const state = await controller.getSchedulerState(now);
        return { ok: true, data: state };
      }
      case 'SCHEDULER_CREATE_TASK': {
        const created = await controller.createScheduledTask(request.payload, now);
        const alarmResult = await reconcileAndSyncAlarms(controller, now);
        const taskError = alarmResult.errorsByTaskId[created.task.id];
        return {
          ok: true,
          data: taskError ? { ...created.task, alarmSyncError: taskError } : created.task,
        };
      }
      case 'SCHEDULER_UPDATE_TASK': {
        const updated = await controller.updateScheduledTask(request.payload, now);
        const alarmResult = await reconcileAndSyncAlarms(controller, now);
        const taskError = alarmResult.errorsByTaskId[updated.task.id];
        return {
          ok: true,
          data: taskError ? { ...updated.task, alarmSyncError: taskError } : updated.task,
        };
      }
      case 'SCHEDULER_TOGGLE_TASK': {
        const toggled = await controller.toggleScheduledTask(
          request.payload.taskId,
          request.payload.enabled,
          now,
        );
        const alarmResult = await reconcileAndSyncAlarms(controller, now);
        const taskError = alarmResult.errorsByTaskId[toggled.task.id];
        return {
          ok: true,
          data: taskError ? { ...toggled.task, alarmSyncError: taskError } : toggled.task,
        };
      }
      case 'SCHEDULER_DELETE_TASK': {
        await controller.deleteScheduledTask(request.payload.taskId, now);
        await reconcileAndSyncAlarms(controller, now);
        return { ok: true, data: { deleted: true } };
      }
      case 'SCHEDULER_RUN_NOW': {
        const runResult = await executeManualRun(controller, request.payload.taskId, now);
        return { ok: true, data: runResult };
      }
      case 'SCHEDULER_RECONCILE': {
        await recoverAndReconcileScheduler(controller, now);
        const state = await controller.getSchedulerState(now);
        return { ok: true, data: state };
      }
      case 'PROFILE_GET_STATE': {
        const profile = await controller.getProfileState(now);
        return { ok: true, data: profile };
      }
      case 'PROFILE_CREATE_DRAFT': {
        const res = await controller.createProfileDraft(request.payload, now);
        return { ok: true, data: res.profile };
      }
      case 'PROFILE_UPDATE_DRAFT': {
        const res = await controller.updateProfileDraft(request.payload, now);
        return { ok: true, data: res.profile };
      }
      case 'PROFILE_DUPLICATE_DRAFT': {
        const res = await controller.duplicateProfileDraft(request.payload.draftId, now);
        return { ok: true, data: res.profile };
      }
      case 'PROFILE_DELETE_DRAFT': {
        const profile = await controller.deleteProfileDraft(request.payload.draftId, now);
        return { ok: true, data: profile };
      }
      case 'PROFILE_SELECT_DRAFT': {
        const profile = await controller.selectActiveProfileDraft(request.payload.draftId, now);
        return { ok: true, data: profile };
      }
      case 'PROFILE_CREATE_SNAPSHOT': {
        const res = await controller.createProfileSnapshot(
          request.payload.draftId,
          request.payload.source ?? 'manual',
          request.payload.note,
          now,
        );
        return { ok: true, data: res.profile };
      }
      case 'PROFILE_RESTORE_SNAPSHOT': {
        const res = await controller.restoreSnapshotToDraft(request.payload.snapshotId, now);
        return { ok: true, data: res.profile };
      }
      case 'PROFILE_START_SESSION': {
        const res = await controller.startMaintenanceSession(
          request.payload?.draftId,
          'manual',
          undefined,
          now,
        );
        return { ok: true, data: res.profile };
      }
      case 'PROFILE_UPDATE_SESSION': {
        const res = await controller.updateMaintenanceSession(
          request.payload.sessionId,
          request.payload.status,
          request.payload.confirmedFields ?? [],
          request.payload.note,
          now,
        );
        return { ok: true, data: res.profile };
      }
      case 'PROFILE_ADD_OBSERVATION': {
        const res = await controller.addVisibilityObservation(request.payload, now);
        return { ok: true, data: res.profile };
      }
      case 'RADAR_GET_STATE': {
        const radar = await controller.getRadarState(now);
        return { ok: true, data: radar };
      }
      case 'RADAR_CREATE_SEARCH': {
        const res = await controller.createSavedSearch(request.payload, now);
        return { ok: true, data: res.radar };
      }
      case 'RADAR_UPDATE_SEARCH': {
        const res = await controller.updateSavedSearch(request.payload, now);
        return { ok: true, data: res.radar };
      }
      case 'RADAR_DUPLICATE_SEARCH': {
        const res = await controller.duplicateSavedSearch(request.payload.searchId, now);
        return { ok: true, data: res.radar };
      }
      case 'RADAR_DELETE_SEARCH': {
        const radar = await controller.deleteSavedSearch(request.payload.searchId, now);
        return { ok: true, data: radar };
      }
      case 'RADAR_CREATE_JOB': {
        const res = await controller.createJobOpportunity(
          request.payload.job,
          { allowPossibleDuplicate: request.payload.allowPossibleDuplicate ?? false },
          now,
        );
        return { ok: true, data: res.radar };
      }
      case 'RADAR_UPDATE_JOB': {
        const res = await controller.updateJobOpportunity(request.payload, now);
        return { ok: true, data: res.radar };
      }
      case 'RADAR_DELETE_JOB': {
        const radar = await controller.deleteJobOpportunity(request.payload.jobId, now);
        return { ok: true, data: radar };
      }
      case 'RADAR_IMPORT_JOBS': {
        const res = await controller.importJobOpportunities(request.payload.items, now);
        return { ok: true, data: res };
      }
      case 'RADAR_UPDATE_PREFERENCES': {
        const radar = await controller.updateRadarPreferences(request.payload, now);
        return { ok: true, data: radar };
      }
      case 'RADAR_UPDATE_REVIEW': {
        const res = await controller.updateSearchReviewSession(
          request.payload.reviewId,
          request.payload.status,
          request.payload.note,
          now,
        );
        return { ok: true, data: res.radar };
      }
      case 'APPLICATION_GET_STATE': {
        const tracker = await controller.getTrackerState(now);
        return { ok: true, data: tracker };
      }
      case 'APPLICATION_CREATE': {
        const { allowDuplicateAttempt, ...appInput } = request.payload;
        const res = await controller.createApplication(
          appInput,
          { allowDuplicateAttempt: allowDuplicateAttempt ?? false },
          now,
        );
        return { ok: true, data: res.tracker };
      }
      case 'APPLICATION_UPDATE': {
        const res = await controller.updateApplication(request.payload, now);
        if (
          request.payload.status === 'offer' ||
          request.payload.status === 'rejected' ||
          request.payload.status === 'withdrawn'
        ) {
          await reconcileAndSyncAlarms(controller, now);
        }
        return { ok: true, data: res.tracker };
      }
      case 'APPLICATION_ADD_NOTE': {
        const res = await controller.addApplicationTimelineNote(
          request.payload.applicationId,
          request.payload.eventKind,
          request.payload.note,
          now,
        );
        return { ok: true, data: res.tracker };
      }
      case 'APPLICATION_ADD_EVENT': {
        const res = await controller.addApplicationEvent(request.payload, now);
        if (request.payload.createReminder) {
          await reconcileAndSyncAlarms(controller, now);
        }
        return { ok: true, data: res.tracker };
      }
      case 'APPLICATION_UPDATE_EVENT': {
        const res = await controller.updateApplicationEvent(request.payload, now);
        if (res.event.reminderTaskId) {
          await reconcileAndSyncAlarms(controller, now);
        }
        return { ok: true, data: res.tracker };
      }
      case 'APPLICATION_DELETE': {
        const tracker = await controller.deleteApplication(request.payload.applicationId, now);
        await reconcileAndSyncAlarms(controller, now);
        return { ok: true, data: tracker };
      }
    }
  } catch (err) {
    if (err instanceof CareerDotStorageError) {
      return {
        ok: false,
        error: err.message,
        code: err.code,
      } satisfies RuntimeErrorResult;
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unexpected background storage error.',
    } satisfies RuntimeErrorResult;
  }
}

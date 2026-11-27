import { z } from 'zod';
import { clearAllCareerDotAlarms } from '@/src/features/scheduler/alarms';
import {
  executeManualRun,
  reconcileAndSyncAlarms,
  recoverAndReconcileScheduler,
} from '@/src/features/scheduler/executor';
import {
  CareerDotStorageError,
  NonEmptyIdSchema,
  ScheduledTaskKindSchema,
  type StorageController,
  type StorageErrorCode,
} from '@/src/shared/storage';
import { ThemePreferenceSchema } from '@/src/shared/theme/theme';

const SchedulePayloadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  kind: ScheduledTaskKindSchema,
  timeOfDay: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  enabled: z.boolean(),
  notificationsEnabled: z.boolean(),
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

  if (messageType && (messageType.startsWith('STORAGE_') || messageType.startsWith('SCHEDULER_'))) {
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

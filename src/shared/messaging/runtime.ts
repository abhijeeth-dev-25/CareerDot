import { z } from 'zod';
import {
  CareerDotStorageError,
  type StorageController,
  type StorageErrorCode,
} from '@/src/shared/storage';
import { ThemePreferenceSchema } from '@/src/shared/theme/theme';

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

  if (messageType && messageType.startsWith('STORAGE_')) {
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
        return { ok: true, data: imported };
      }
      case 'STORAGE_RESET_WORKSPACE': {
        const settings = await controller.resetWorkspace(now);
        return { ok: true, data: settings };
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

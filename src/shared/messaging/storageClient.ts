import { z } from 'zod';
import {
  CareerDotBackupV1Schema,
  UserSettingsSchema,
  type CareerDotBackupV1,
  type StorageUsageInfo,
  type UserSettings,
} from '@/src/shared/storage';
import type { ThemePreference } from '@/src/shared/theme/theme';
import type { RuntimeRequest } from './runtime';

export type ClientResult<T> = { ok: true; data: T } | { ok: false; error: string };

const StorageUsageSchema = z.object({
  bytesInUse: z.number().nonnegative(),
  quotaBytes: z.number().positive(),
  percentUsed: z.number().min(0).max(100),
});

const InitResponseSchema = z.object({
  settings: UserSettingsSchema,
  migratedLegacyTheme: z.boolean(),
  migratedSchema: z.boolean(),
});

const ImportResponseSchema = z.object({
  settings: UserSettingsSchema,
});

const EnvelopeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string().min(1) }),
]);

async function sendValidatedStorageMessage<T extends z.ZodType>(
  request: RuntimeRequest,
  dataSchema: T,
): Promise<ClientResult<z.infer<T>>> {
  try {
    const raw: unknown = await browser.runtime.sendMessage(request);
    const envelope = EnvelopeSchema.safeParse(raw);
    if (!envelope.success) {
      return { ok: false, error: 'Invalid response from background storage service.' };
    }
    if (!envelope.data.ok) {
      return { ok: false, error: envelope.data.error };
    }
    const parsedData = dataSchema.safeParse(envelope.data.data);
    if (!parsedData.success) {
      return { ok: false, error: 'Invalid data payload from background storage service.' };
    }
    return { ok: true, data: parsedData.data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach background storage service.',
    };
  }
}

export function initializeStorageClient(
  legacyTheme?: ThemePreference,
  checkLegacyTheme: boolean = true,
) {
  return sendValidatedStorageMessage(
    {
      type: 'STORAGE_INIT',
      payload: {
        checkLegacyTheme,
        ...(legacyTheme !== undefined ? { legacyTheme } : {}),
      },
    },
    InitResponseSchema,
  );
}

export function getSettingsClient(): Promise<ClientResult<UserSettings>> {
  return sendValidatedStorageMessage({ type: 'STORAGE_GET_SETTINGS' }, UserSettingsSchema);
}

export function setThemeClient(theme: ThemePreference): Promise<ClientResult<UserSettings>> {
  return sendValidatedStorageMessage(
    { type: 'STORAGE_SET_THEME', payload: { theme } },
    UserSettingsSchema,
  );
}

export function getStorageUsageClient(): Promise<ClientResult<StorageUsageInfo>> {
  return sendValidatedStorageMessage({ type: 'STORAGE_GET_USAGE' }, StorageUsageSchema);
}

export function exportBackupClient(): Promise<ClientResult<CareerDotBackupV1>> {
  return sendValidatedStorageMessage({ type: 'STORAGE_EXPORT_BACKUP' }, CareerDotBackupV1Schema);
}

export function importBackupClient(
  rawJson: string,
): Promise<ClientResult<{ settings: UserSettings }>> {
  return sendValidatedStorageMessage(
    { type: 'STORAGE_IMPORT_BACKUP', payload: { rawJson } },
    ImportResponseSchema,
  );
}

export function resetWorkspaceClient(): Promise<ClientResult<UserSettings>> {
  return sendValidatedStorageMessage({ type: 'STORAGE_RESET_WORKSPACE' }, UserSettingsSchema);
}

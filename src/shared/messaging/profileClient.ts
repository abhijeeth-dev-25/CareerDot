import { z } from 'zod';
import {
  ProfileCollectionSchema,
  type MaintenanceSessionStatus,
  type ProfileCollection,
  type ProfileDraftInput,
  type ProfileSnapshotSource,
  type UpdateProfileDraftInput,
  type VisibilityObservationInput,
} from '@/src/shared/storage';
import type { RuntimeRequest } from './runtime';
import type { ClientResult } from './storageClient';

const EnvelopeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string().min(1) }),
]);

async function sendProfileMessage<T>(
  request: RuntimeRequest,
  dataSchema: z.ZodType<T>,
): Promise<ClientResult<T>> {
  try {
    const raw: unknown = await browser.runtime.sendMessage(request);
    const envelope = EnvelopeSchema.safeParse(raw);
    if (!envelope.success) {
      return { ok: false, error: 'Invalid response from profile service.' };
    }
    if (!envelope.data.ok) {
      return { ok: false, error: envelope.data.error };
    }
    const parsedData = dataSchema.safeParse(envelope.data.data);
    if (!parsedData.success) {
      return { ok: false, error: 'Invalid profile payload from background service.' };
    }
    return { ok: true, data: parsedData.data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach profile service.',
    };
  }
}

export function getProfileStateClient(): Promise<ClientResult<ProfileCollection>> {
  return sendProfileMessage<ProfileCollection>(
    { type: 'PROFILE_GET_STATE' },
    ProfileCollectionSchema,
  );
}

export function createProfileDraftClient(
  payload: ProfileDraftInput,
): Promise<ClientResult<ProfileCollection>> {
  return sendProfileMessage<ProfileCollection>(
    { type: 'PROFILE_CREATE_DRAFT', payload },
    ProfileCollectionSchema,
  );
}

export function updateProfileDraftClient(
  payload: UpdateProfileDraftInput,
): Promise<ClientResult<ProfileCollection>> {
  return sendProfileMessage<ProfileCollection>(
    { type: 'PROFILE_UPDATE_DRAFT', payload },
    ProfileCollectionSchema,
  );
}

export function duplicateProfileDraftClient(
  draftId: string,
): Promise<ClientResult<ProfileCollection>> {
  return sendProfileMessage<ProfileCollection>(
    { type: 'PROFILE_DUPLICATE_DRAFT', payload: { draftId } },
    ProfileCollectionSchema,
  );
}

export function deleteProfileDraftClient(
  draftId: string,
): Promise<ClientResult<ProfileCollection>> {
  return sendProfileMessage<ProfileCollection>(
    { type: 'PROFILE_DELETE_DRAFT', payload: { draftId } },
    ProfileCollectionSchema,
  );
}

export function selectActiveProfileDraftClient(
  draftId: string,
): Promise<ClientResult<ProfileCollection>> {
  return sendProfileMessage<ProfileCollection>(
    { type: 'PROFILE_SELECT_DRAFT', payload: { draftId } },
    ProfileCollectionSchema,
  );
}

export function createProfileSnapshotClient(
  draftId: string,
  source: ProfileSnapshotSource = 'manual',
  note?: string,
): Promise<ClientResult<ProfileCollection>> {
  return sendProfileMessage<ProfileCollection>(
    {
      type: 'PROFILE_CREATE_SNAPSHOT',
      payload: { draftId, source, ...(note ? { note } : {}) },
    },
    ProfileCollectionSchema,
  );
}

export function restoreSnapshotClient(
  snapshotId: string,
): Promise<ClientResult<ProfileCollection>> {
  return sendProfileMessage<ProfileCollection>(
    { type: 'PROFILE_RESTORE_SNAPSHOT', payload: { snapshotId } },
    ProfileCollectionSchema,
  );
}

export function startMaintenanceSessionClient(
  draftId?: string,
): Promise<ClientResult<ProfileCollection>> {
  return sendProfileMessage<ProfileCollection>(
    {
      type: 'PROFILE_START_SESSION',
      ...(draftId ? { payload: { draftId } } : {}),
    },
    ProfileCollectionSchema,
  );
}

export function updateMaintenanceSessionClient(
  sessionId: string,
  status: MaintenanceSessionStatus,
  confirmedFields: string[] = [],
  note?: string,
): Promise<ClientResult<ProfileCollection>> {
  return sendProfileMessage<ProfileCollection>(
    {
      type: 'PROFILE_UPDATE_SESSION',
      payload: {
        sessionId,
        status,
        confirmedFields,
        ...(note ? { note } : {}),
      },
    },
    ProfileCollectionSchema,
  );
}

export function addVisibilityObservationClient(
  payload: VisibilityObservationInput,
): Promise<ClientResult<ProfileCollection>> {
  return sendProfileMessage<ProfileCollection>(
    { type: 'PROFILE_ADD_OBSERVATION', payload },
    ProfileCollectionSchema,
  );
}

import { z } from 'zod';
import {
  TrackerCollectionSchema,
  type AddApplicationEventInput,
  type CreateApplicationInput,
  type TrackerCollection,
  type UpdateApplicationEventInput,
  type UpdateApplicationInput,
} from '@/src/shared/storage';
import type { RuntimeRequest } from './runtime';
import type { ClientResult } from './storageClient';

const EnvelopeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string().min(1) }),
]);

async function sendApplicationMessage<T>(
  request: RuntimeRequest,
  dataSchema: z.ZodType<T>,
): Promise<ClientResult<T>> {
  try {
    const raw: unknown = await browser.runtime.sendMessage(request);
    const envelope = EnvelopeSchema.safeParse(raw);
    if (!envelope.success) {
      return { ok: false, error: 'Invalid response from Application Tracker service.' };
    }
    if (!envelope.data.ok) {
      return { ok: false, error: envelope.data.error };
    }
    const parsedData = dataSchema.safeParse(envelope.data.data);
    if (!parsedData.success) {
      return { ok: false, error: 'Invalid Application Tracker payload from background service.' };
    }
    return { ok: true, data: parsedData.data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach Application Tracker service.',
    };
  }
}

export function getTrackerStateClient(): Promise<ClientResult<TrackerCollection>> {
  return sendApplicationMessage<TrackerCollection>(
    { type: 'APPLICATION_GET_STATE' },
    TrackerCollectionSchema,
  );
}

export function createApplicationClient(
  payload: CreateApplicationInput & { allowDuplicateAttempt?: boolean | undefined },
): Promise<ClientResult<TrackerCollection>> {
  return sendApplicationMessage<TrackerCollection>(
    { type: 'APPLICATION_CREATE', payload },
    TrackerCollectionSchema,
  );
}

export function updateApplicationClient(
  payload: UpdateApplicationInput,
): Promise<ClientResult<TrackerCollection>> {
  return sendApplicationMessage<TrackerCollection>(
    { type: 'APPLICATION_UPDATE', payload },
    TrackerCollectionSchema,
  );
}

export function addApplicationTimelineNoteClient(
  applicationId: string,
  eventKind: 'recruiter_response' | 'note',
  note: string,
): Promise<ClientResult<TrackerCollection>> {
  return sendApplicationMessage<TrackerCollection>(
    { type: 'APPLICATION_ADD_NOTE', payload: { applicationId, eventKind, note } },
    TrackerCollectionSchema,
  );
}

export function addApplicationEventClient(
  payload: AddApplicationEventInput,
): Promise<ClientResult<TrackerCollection>> {
  return sendApplicationMessage<TrackerCollection>(
    { type: 'APPLICATION_ADD_EVENT', payload },
    TrackerCollectionSchema,
  );
}

export function updateApplicationEventClient(
  payload: UpdateApplicationEventInput,
): Promise<ClientResult<TrackerCollection>> {
  return sendApplicationMessage<TrackerCollection>(
    { type: 'APPLICATION_UPDATE_EVENT', payload },
    TrackerCollectionSchema,
  );
}

export function deleteApplicationClient(
  applicationId: string,
): Promise<ClientResult<TrackerCollection>> {
  return sendApplicationMessage<TrackerCollection>(
    { type: 'APPLICATION_DELETE', payload: { applicationId } },
    TrackerCollectionSchema,
  );
}

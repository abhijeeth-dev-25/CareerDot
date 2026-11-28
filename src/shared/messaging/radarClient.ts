import { z } from 'zod';
import {
  RadarCollectionSchema,
  type JobOpportunityInput,
  type RadarCollection,
  type RadarPreferences,
  type SavedSearchInput,
  type UpdateJobOpportunityInput,
  type UpdateSavedSearchInput,
} from '@/src/shared/storage';
import type { RuntimeRequest } from './runtime';
import type { ClientResult } from './storageClient';

const EnvelopeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string().min(1) }),
]);

async function sendRadarMessage<T>(
  request: RuntimeRequest,
  dataSchema: z.ZodType<T>,
): Promise<ClientResult<T>> {
  try {
    const raw: unknown = await browser.runtime.sendMessage(request);
    const envelope = EnvelopeSchema.safeParse(raw);
    if (!envelope.success) {
      return { ok: false, error: 'Invalid response from Job Radar service.' };
    }
    if (!envelope.data.ok) {
      return { ok: false, error: envelope.data.error };
    }
    const parsedData = dataSchema.safeParse(envelope.data.data);
    if (!parsedData.success) {
      return { ok: false, error: 'Invalid Job Radar payload from background service.' };
    }
    return { ok: true, data: parsedData.data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach Job Radar service.',
    };
  }
}

export function getRadarStateClient(): Promise<ClientResult<RadarCollection>> {
  return sendRadarMessage<RadarCollection>({ type: 'RADAR_GET_STATE' }, RadarCollectionSchema);
}

export function createSavedSearchClient(
  payload: SavedSearchInput,
): Promise<ClientResult<RadarCollection>> {
  return sendRadarMessage<RadarCollection>(
    { type: 'RADAR_CREATE_SEARCH', payload },
    RadarCollectionSchema,
  );
}

export function updateSavedSearchClient(
  payload: UpdateSavedSearchInput,
): Promise<ClientResult<RadarCollection>> {
  return sendRadarMessage<RadarCollection>(
    { type: 'RADAR_UPDATE_SEARCH', payload },
    RadarCollectionSchema,
  );
}

export function duplicateSavedSearchClient(
  searchId: string,
): Promise<ClientResult<RadarCollection>> {
  return sendRadarMessage<RadarCollection>(
    { type: 'RADAR_DUPLICATE_SEARCH', payload: { searchId } },
    RadarCollectionSchema,
  );
}

export function deleteSavedSearchClient(searchId: string): Promise<ClientResult<RadarCollection>> {
  return sendRadarMessage<RadarCollection>(
    { type: 'RADAR_DELETE_SEARCH', payload: { searchId } },
    RadarCollectionSchema,
  );
}

export function createJobOpportunityClient(
  job: JobOpportunityInput,
  allowPossibleDuplicate: boolean = false,
): Promise<ClientResult<RadarCollection>> {
  return sendRadarMessage<RadarCollection>(
    { type: 'RADAR_CREATE_JOB', payload: { job, allowPossibleDuplicate } },
    RadarCollectionSchema,
  );
}

export function updateJobOpportunityClient(
  payload: UpdateJobOpportunityInput,
): Promise<ClientResult<RadarCollection>> {
  return sendRadarMessage<RadarCollection>(
    { type: 'RADAR_UPDATE_JOB', payload },
    RadarCollectionSchema,
  );
}

export function deleteJobOpportunityClient(jobId: string): Promise<ClientResult<RadarCollection>> {
  return sendRadarMessage<RadarCollection>(
    { type: 'RADAR_DELETE_JOB', payload: { jobId } },
    RadarCollectionSchema,
  );
}

const ImportJobsResponseSchema = z.object({
  addedCount: z.number(),
  skippedDuplicates: z.number(),
  radar: RadarCollectionSchema,
});

export function importJobOpportunitiesClient(
  items: JobOpportunityInput[],
): Promise<
  ClientResult<{ addedCount: number; skippedDuplicates: number; radar: RadarCollection }>
> {
  return sendRadarMessage(
    { type: 'RADAR_IMPORT_JOBS', payload: { items } },
    ImportJobsResponseSchema,
  );
}

export function updateRadarPreferencesClient(
  payload: Omit<RadarPreferences, 'updatedAt'>,
): Promise<ClientResult<RadarCollection>> {
  return sendRadarMessage<RadarCollection>(
    { type: 'RADAR_UPDATE_PREFERENCES', payload },
    RadarCollectionSchema,
  );
}

export function updateSearchReviewClient(
  reviewId: string,
  status: 'completed' | 'dismissed',
  note?: string,
): Promise<ClientResult<RadarCollection>> {
  return sendRadarMessage<RadarCollection>(
    {
      type: 'RADAR_UPDATE_REVIEW',
      payload: { reviewId, status, ...(note ? { note } : {}) },
    },
    RadarCollectionSchema,
  );
}

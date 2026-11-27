import { z } from 'zod';
import {
  ExecutionStatusSchema,
  ScheduledTaskSchema,
  SchedulerCollectionSchema,
  UserSettingsSchema,
  type CreateScheduleInput,
  type ExecutionStatus,
  type ScheduledTask,
  type SchedulerCollection,
  type UpdateScheduleInput,
  type UserSettings,
} from '@/src/shared/storage';
import type { ClientResult } from './storageClient';
import type { RuntimeRequest } from './runtime';

const EnvelopeSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.unknown() }),
  z.object({ ok: z.literal(false), error: z.string().min(1) }),
]);

const SchedulerStateResponseSchema = z.object({
  scheduler: SchedulerCollectionSchema,
  settings: UserSettingsSchema,
});

const DeleteResponseSchema = z.object({
  deleted: z.boolean(),
});

const RunNowResponseSchema = z.object({
  executed: z.boolean(),
  status: ExecutionStatusSchema.optional(),
  reason: z.string().optional(),
});

async function sendSchedulerMessage<T>(
  request: RuntimeRequest,
  dataSchema: z.ZodType<T>,
): Promise<ClientResult<T>> {
  try {
    const raw: unknown = await browser.runtime.sendMessage(request);
    const envelope = EnvelopeSchema.safeParse(raw);
    if (!envelope.success) {
      return { ok: false, error: 'Invalid response from scheduler service.' };
    }
    if (!envelope.data.ok) {
      return { ok: false, error: envelope.data.error };
    }
    const parsedData = dataSchema.safeParse(envelope.data.data);
    if (!parsedData.success) {
      return { ok: false, error: 'Invalid scheduler payload from background service.' };
    }
    return { ok: true, data: parsedData.data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach scheduler service.',
    };
  }
}

export function getSchedulerStateClient(): Promise<
  ClientResult<{ scheduler: SchedulerCollection; settings: UserSettings }>
> {
  return sendSchedulerMessage({ type: 'SCHEDULER_GET_STATE' }, SchedulerStateResponseSchema);
}

export function createScheduleClient(
  payload: CreateScheduleInput,
): Promise<ClientResult<ScheduledTask>> {
  return sendSchedulerMessage<ScheduledTask>(
    { type: 'SCHEDULER_CREATE_TASK', payload },
    ScheduledTaskSchema,
  );
}

export function updateScheduleClient(
  payload: UpdateScheduleInput,
): Promise<ClientResult<ScheduledTask>> {
  return sendSchedulerMessage<ScheduledTask>(
    { type: 'SCHEDULER_UPDATE_TASK', payload },
    ScheduledTaskSchema,
  );
}

export function toggleScheduleClient(
  taskId: string,
  enabled: boolean,
): Promise<ClientResult<ScheduledTask>> {
  return sendSchedulerMessage<ScheduledTask>(
    { type: 'SCHEDULER_TOGGLE_TASK', payload: { taskId, enabled } },
    ScheduledTaskSchema,
  );
}

export function deleteScheduleClient(taskId: string): Promise<ClientResult<{ deleted: boolean }>> {
  return sendSchedulerMessage(
    { type: 'SCHEDULER_DELETE_TASK', payload: { taskId } },
    DeleteResponseSchema,
  );
}

export function runScheduleNowClient(taskId: string): Promise<
  ClientResult<{
    executed: boolean;
    status?: ExecutionStatus | undefined;
    reason?: string | undefined;
  }>
> {
  return sendSchedulerMessage(
    { type: 'SCHEDULER_RUN_NOW', payload: { taskId } },
    RunNowResponseSchema,
  );
}

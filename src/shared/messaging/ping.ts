import { z } from 'zod';

export const PingRequestSchema = z.object({
  type: z.literal('PING'),
});

export type PingRequest = z.infer<typeof PingRequestSchema>;

export const PongResponseSchema = z.object({
  ok: z.literal(true),
  type: z.literal('PONG'),
  version: z.string().min(1),
  timestamp: z.string().min(1),
});

export type PongResponse = z.infer<typeof PongResponseSchema>;

export const ErrorResponseSchema = z.object({
  ok: z.literal(false),
  error: z.string().min(1),
});

export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export const PingResultSchema = z.union([PongResponseSchema, ErrorResponseSchema]);
export type PingResult = z.infer<typeof PingResultSchema>;

/**
 * Sends a PING message to the background service worker and validates the response.
 * Always returns a structured PingResult even if the runtime rejects.
 */
export async function sendPing(): Promise<PingResult> {
  try {
    const raw: unknown = await browser.runtime.sendMessage({ type: 'PING' });
    const parsed = PingResultSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: 'Invalid response from background worker.',
      };
    }
    return parsed.data;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach background worker.',
    };
  }
}

/**
 * Fails closed if senderId is missing or does not exactly match runtimeId,
 * then validates and handles the runtime message.
 */
export function validateAndHandleRuntimeMessage(
  rawMessage: unknown,
  senderId: string | undefined,
  runtimeId: string,
  extensionVersion: string,
  now: Date = new Date(),
): PingResult {
  if (!senderId || senderId !== runtimeId) {
    return {
      ok: false,
      error: 'Unauthorized message sender.',
    };
  }

  return handleFoundationMessage(rawMessage, extensionVersion, now);
}

/**
 * Validates and handles an incoming runtime message in the background service worker.
 */
export function handleFoundationMessage(
  rawMessage: unknown,
  extensionVersion: string,
  now: Date = new Date(),
): PingResult {
  const parsed = PingRequestSchema.safeParse(rawMessage);
  if (!parsed.success) {
    return {
      ok: false,
      error: 'Unsupported or malformed runtime message.',
    };
  }

  return {
    ok: true,
    type: 'PONG',
    version: extensionVersion,
    timestamp: now.toISOString(),
  };
}

import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import {
  handleFoundationMessage,
  PingResultSchema,
  sendPing,
  validateAndHandleRuntimeMessage,
} from '@/src/shared/messaging/ping';

describe('handleFoundationMessage', () => {
  it('returns PONG with version and ISO timestamp for valid PING', () => {
    const fixedNow = new Date('2026-11-27T18:00:00.000Z');
    const result = handleFoundationMessage({ type: 'PING' }, '0.1.0', fixedNow);

    expect(result).toEqual({
      ok: true,
      type: 'PONG',
      version: '0.1.0',
      timestamp: '2026-11-27T18:00:00.000Z',
    });
    expect(PingResultSchema.safeParse(result).success).toBe(true);
  });

  it('rejects unknown message types cleanly', () => {
    const result = handleFoundationMessage({ type: 'UNKNOWN_OP' }, '0.1.0');
    expect(result).toEqual({
      ok: false,
      error: 'Unsupported or malformed runtime message.',
    });
  });

  it('rejects malformed or null payloads', () => {
    expect(handleFoundationMessage(null, '0.1.0').ok).toBe(false);
    expect(handleFoundationMessage('PING', '0.1.0').ok).toBe(false);
    expect(handleFoundationMessage({}, '0.1.0').ok).toBe(false);
  });
});

describe('validateAndHandleRuntimeMessage (fail-closed sender check)', () => {
  it('rejects missing sender.id', () => {
    const result = validateAndHandleRuntimeMessage({ type: 'PING' }, undefined, 'ext-123', '0.1.0');
    expect(result).toEqual({
      ok: false,
      error: 'Unauthorized message sender.',
    });
  });

  it('rejects mismatched sender.id', () => {
    const result = validateAndHandleRuntimeMessage(
      { type: 'PING' },
      'other-ext-999',
      'ext-123',
      '0.1.0',
    );
    expect(result).toEqual({
      ok: false,
      error: 'Unauthorized message sender.',
    });
  });

  it('accepts exact matching sender.id', () => {
    const fixedNow = new Date('2026-11-27T18:00:00.000Z');
    const result = validateAndHandleRuntimeMessage(
      { type: 'PING' },
      'ext-123',
      'ext-123',
      '0.1.0',
      fixedNow,
    );
    expect(result).toEqual({
      ok: true,
      type: 'PONG',
      version: '0.1.0',
      timestamp: '2026-11-27T18:00:00.000Z',
    });
  });
});

describe('sendPing structured error handling', () => {
  it('returns structured error when runtime.sendMessage rejects', async () => {
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockRejectedValueOnce(
      new Error('Service worker inactive'),
    );

    const result = await sendPing();
    expect(result).toEqual({
      ok: false,
      error: 'Service worker inactive',
    });
  });

  it('returns structured error when response is malformed', async () => {
    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockResolvedValueOnce({
      unexpected: true,
    } as never);

    const result = await sendPing();
    expect(result).toEqual({
      ok: false,
      error: 'Invalid response from background worker.',
    });
  });
});

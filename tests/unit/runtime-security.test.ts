import { describe, expect, it } from 'vitest';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import { StorageController, createBrowserStorageAdapter } from '@/src/shared/storage';

const RUNTIME_ID = 'careerdot-ext-id';
const BASE_URL = 'chrome-extension://careerdot-ext-id/';
const NOW = new Date('2026-11-28T00:00:00.000Z');

describe('runtime message security and validation', () => {
  it('rejects missing or mismatched sender.id', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());

    const missing = await handleRuntimeMessage(
      { type: 'PING' },
      undefined,
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
      NOW,
    );
    expect(missing).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });

    const foreign = await handleRuntimeMessage(
      { type: 'PING' },
      { id: 'other-extension', url: BASE_URL },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
      NOW,
    );
    expect(foreign).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });
  });

  it('rejects malformed runtime messages', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    const result = await handleRuntimeMessage(
      { type: 'STORAGE_SET_THEME', payload: { theme: 'neon' } },
      { id: RUNTIME_ID, url: `${BASE_URL}dashboard.html` },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
      NOW,
    );
    expect(result).toMatchObject({ ok: false, code: 'VALIDATION_FAILED' });
  });

  it('rejects privileged storage mutations from non-extension-page senders (e.g., content scripts)', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());

    const fromWebPage = await handleRuntimeMessage(
      { type: 'STORAGE_RESET_WORKSPACE' },
      { id: RUNTIME_ID, url: 'https://www.naukri.com/mnjuser/profile' },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
      NOW,
    );
    expect(fromWebPage).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });

    const missingUrl = await handleRuntimeMessage(
      { type: 'STORAGE_IMPORT_BACKUP', payload: { rawJson: '{}' } },
      { id: RUNTIME_ID },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
      NOW,
    );
    expect(missingUrl).toMatchObject({ ok: false, code: 'UNAUTHORIZED' });
  });

  it('executes valid privileged requests from extension pages', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    const result = await handleRuntimeMessage(
      { type: 'STORAGE_SET_THEME', payload: { theme: 'dark' } },
      { id: RUNTIME_ID, url: `${BASE_URL}popup.html` },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
      NOW,
    );
    expect(result).toMatchObject({
      ok: true,
      data: { theme: 'dark' },
    });
  });
});

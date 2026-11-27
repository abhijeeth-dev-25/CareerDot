import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import { StorageController, createBrowserStorageAdapter } from '@/src/shared/storage';

export default defineBackground(() => {
  const controller = new StorageController(createBrowserStorageAdapter());

  browser.runtime.onInstalled.addListener((details) => {
    console.info('[CareerDot] Extension installed/updated:', details.reason);
    void controller.initialize().catch((err: unknown) => {
      console.error('[CareerDot] Storage initialization failed on install:', err);
    });
  });

  browser.runtime.onStartup.addListener(() => {
    void controller.initialize().catch((err: unknown) => {
      console.error('[CareerDot] Storage initialization failed on startup:', err);
    });
  });

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const version = browser.runtime.getManifest().version;
    const baseUrl = browser.runtime.getURL('');

    void handleRuntimeMessage(
      message,
      { id: sender.id, url: sender.url },
      browser.runtime.id,
      baseUrl,
      version,
      controller,
    )
      .then((response) => {
        sendResponse(response);
      })
      .catch((err: unknown) => {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Unexpected background worker error.',
        });
      });

    return true;
  });
});

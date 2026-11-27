import { validateAndHandleRuntimeMessage } from '@/src/shared/messaging/ping';

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener((details) => {
    console.info('[CareerDot] Extension installed/updated:', details.reason);
  });

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const version = browser.runtime.getManifest().version;
    const response = validateAndHandleRuntimeMessage(
      message,
      sender.id,
      browser.runtime.id,
      version,
    );
    sendResponse(response);
    return false;
  });
});

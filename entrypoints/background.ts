import { parseAlarmTaskId } from '@/src/features/scheduler/alarms';
import { ensureSchedulerReady, handleFiredAlarm } from '@/src/features/scheduler/executor';
import { parseNotificationTargetSection } from '@/src/features/scheduler/notifications';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import { buildDashboardUrl } from '@/src/shared/navigation/sections';
import { StorageController, createBrowserStorageAdapter } from '@/src/shared/storage';

export default defineBackground(() => {
  const controller = new StorageController(createBrowserStorageAdapter());

  browser.runtime.onInstalled.addListener((details) => {
    console.info('[CareerDot] Extension installed/updated:', details.reason);
    void ensureSchedulerReady(controller).catch((err: unknown) => {
      console.error('[CareerDot] Scheduler recovery failed on install:', err);
    });
  });

  browser.runtime.onStartup.addListener(() => {
    void ensureSchedulerReady(controller).catch((err: unknown) => {
      console.error('[CareerDot] Scheduler recovery failed on startup:', err);
    });
  });

  browser.alarms.onAlarm.addListener((alarm) => {
    const taskId = parseAlarmTaskId(alarm.name);
    if (!taskId) {
      return;
    }
    void ensureSchedulerReady(controller)
      .then(() => handleFiredAlarm(controller, taskId, alarm.scheduledTime))
      .catch((err: unknown) => {
        console.error('[CareerDot] Failed to handle fired alarm:', err);
      });
  });

  browser.notifications.onClicked.addListener((notificationId) => {
    const section = parseNotificationTargetSection(notificationId);
    if (!section) {
      return;
    }
    const url = buildDashboardUrl(section);
    void browser.tabs.create({ url }).catch((err: unknown) => {
      console.error('[CareerDot] Failed to open dashboard from notification:', err);
    });
    void browser.notifications.clear(notificationId).catch(() => undefined);
  });

  browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
    const version = browser.runtime.getManifest().version;
    const baseUrl = browser.runtime.getURL('');
    const msgType =
      typeof message === 'object' && message !== null && 'type' in message
        ? (message as { type?: unknown }).type
        : undefined;
    const bypassSchedulerInit =
      msgType === 'PING' ||
      msgType === 'STORAGE_IMPORT_BACKUP' ||
      msgType === 'STORAGE_RESET_WORKSPACE';

    const readyPromise = bypassSchedulerInit ? Promise.resolve() : ensureSchedulerReady(controller);

    void readyPromise
      .then(() =>
        handleRuntimeMessage(
          message,
          { id: sender.id, url: sender.url },
          browser.runtime.id,
          baseUrl,
          version,
          controller,
        ),
      )
      .then((response) => {
        sendResponse(response);
      })
      .catch((err: unknown) => {
        console.error('[CareerDot] Background message failed:', err);
        sendResponse({
          ok: false,
          error:
            err instanceof Error && err.name === 'CareerDotStorageError'
              ? err.message
              : 'Unexpected background worker error.',
        });
      });

    return true;
  });
});

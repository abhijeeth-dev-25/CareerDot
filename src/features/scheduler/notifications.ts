import { parseDashboardSection, type DashboardSection } from '@/src/shared/navigation/sections';
import type { ReminderPayload } from './handlers';

export const NOTIFICATION_PREFIX = 'careerd:notif:' as const;

export function buildNotificationId(executionKey: string, targetSection: DashboardSection): string {
  return `${NOTIFICATION_PREFIX}${targetSection}:${executionKey}`;
}

export function parseNotificationTargetSection(notificationId: string): DashboardSection | null {
  if (!notificationId.startsWith(NOTIFICATION_PREFIX)) {
    return null;
  }
  const rest = notificationId.slice(NOTIFICATION_PREFIX.length);
  const colonIdx = rest.indexOf(':');
  if (colonIdx <= 0) {
    return 'overview';
  }
  const rawSection = rest.slice(0, colonIdx);
  return parseDashboardSection(`?section=${rawSection}`);
}

export interface NotificationDeliveryResult {
  submitted: boolean;
  error?: string | undefined;
}

/**
 * Submits a local Chrome notification using CareerDot's approved icon.
 * Returns structured status rather than throwing if notifications are unavailable/rejected.
 */
export async function sendReminderNotification(
  executionKey: string,
  payload: ReminderPayload,
): Promise<NotificationDeliveryResult> {
  if (typeof browser.notifications.create !== 'function') {
    return {
      submitted: false,
      error: 'Chrome notifications API is unavailable.',
    };
  }

  const notificationId = buildNotificationId(executionKey, payload.targetSection);
  const iconUrl = browser.runtime.getURL('/icons/icon-128.png');

  try {
    await browser.notifications.create(notificationId, {
      type: 'basic',
      iconUrl,
      title: payload.title,
      message: payload.message,
    });
    return { submitted: true };
  } catch (err) {
    return {
      submitted: false,
      error: err instanceof Error ? err.message : 'Unable to submit browser notification.',
    };
  }
}

import path from 'node:path';
import { chromium, expect, test } from '@playwright/test';

const extensionPath = path.resolve(process.cwd(), '.output/chrome-mv3');

test.describe('CareerDot Extension Smoke Tests (CI)', () => {
  test('loads MV3 extension, verifies popup deep-link, dashboard sections, and theme switching', async () => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: true,
      args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    });

    try {
      let [serviceWorker] = context.serviceWorkers();
      if (!serviceWorker) {
        serviceWorker = await context.waitForEvent('serviceworker', { timeout: 15_000 });
      }

      const extensionId = serviceWorker.url().split('/')[2];
      if (!extensionId) {
        throw new Error('Failed to resolve extension ID from service worker URL.');
      }

      const popupPage = await context.newPage();
      await popupPage.goto(`chrome-extension://${extensionId}/popup.html`);

      await expect(popupPage.getByText('CareerDot')).toBeVisible();
      await expect(popupPage.getByTestId('popup-status')).toContainText('Local · Private');

      const [dashboardPage] = await Promise.all([
        context.waitForEvent('page'),
        popupPage.getByRole('button', { name: /Job Radar/i }).click(),
      ]);

      await dashboardPage.waitForLoadState('domcontentloaded');
      expect(dashboardPage.url()).toBe(
        `chrome-extension://${extensionId}/dashboard.html?section=radar`,
      );
      await expect(dashboardPage.getByRole('heading', { name: 'Job Radar' })).toBeVisible();

      await dashboardPage.getByRole('button', { name: /^Today/i }).click();
      await expect(dashboardPage.getByText('Nothing scheduled for today')).toBeVisible();

      await dashboardPage.getByRole('button', { name: /^Scheduler/i }).click();
      await dashboardPage.getByRole('button', { name: /New Schedule/i }).click();
      await dashboardPage.getByLabel('Task name').fill('CI E2E Reminder');
      await dashboardPage.getByRole('button', { name: 'Save Schedule' }).click();
      await expect(dashboardPage.getByTestId('schedule-list')).toContainText('CI E2E Reminder');

      await dashboardPage.getByRole('button', { name: 'Run Now' }).click();
      await dashboardPage.getByRole('button', { name: /^Activity/i }).click();
      await expect(dashboardPage.getByTestId('activity-log-list')).toContainText('CI E2E Reminder');

      await dashboardPage.getByRole('button', { name: /^Today/i }).click();
      await expect(dashboardPage.getByTestId('today-upcoming-list')).toContainText(
        'CI E2E Reminder',
      );

      await dashboardPage.getByRole('button', { name: /^Settings/i }).click();
      await expect(dashboardPage.getByTestId('dashboard-sw-info')).toContainText('PONG');
      await expect(dashboardPage.getByTestId('storage-usage-text')).toContainText('/ 10.00 MB');
      await expect(dashboardPage.getByRole('button', { name: /Export Backup/i })).toBeVisible();
      await expect(dashboardPage.getByRole('button', { name: /Import Backup/i })).toBeVisible();
      await expect(dashboardPage.getByRole('button', { name: /Reset Workspace/i })).toBeVisible();

      await dashboardPage.getByRole('radio', { name: 'Dark' }).click();
      await expect(dashboardPage.locator('html')).toHaveAttribute('data-theme', 'dark');

      await dashboardPage.reload();
      await expect(dashboardPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    } finally {
      await context.close();
    }
  });
});

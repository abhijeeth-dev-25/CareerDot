import path from 'node:path';
import { chromium, expect, test } from '@playwright/test';

const extensionPath = path.resolve(process.cwd(), '.output/chrome-mv3');
const screenshotDir = path.resolve(process.cwd(), 'test-results/screenshots');

test.describe('CareerDot Extension Smoke Tests', () => {
  test('loads MV3 extension, verifies popup PING, and opens dashboard', async () => {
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
      await expect(popupPage.getByTestId('sw-status')).toContainText('Connected (v0.1.0)');
      await popupPage.screenshot({
        path: path.join(screenshotDir, 'popup.png'),
        fullPage: true,
      });

      const [dashboardPage] = await Promise.all([
        context.waitForEvent('page'),
        popupPage.getByRole('button', { name: /Open Dashboard/i }).click(),
      ]);

      await dashboardPage.waitForLoadState('domcontentloaded');
      expect(dashboardPage.url()).toBe(`chrome-extension://${extensionId}/dashboard.html`);

      await expect(dashboardPage.getByTestId('dashboard-sw-info')).toContainText('PONG');
      await expect(dashboardPage.getByTestId('dashboard-sw-info')).toContainText('0.1.0');

      await dashboardPage.getByRole('button', { name: /Scheduler/i }).click();
      await expect(dashboardPage.getByRole('heading', { name: 'Scheduler' })).toBeVisible();

      await dashboardPage.screenshot({
        path: path.join(screenshotDir, 'dashboard.png'),
        fullPage: true,
      });
    } finally {
      await context.close();
    }
  });
});

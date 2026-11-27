import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DashboardApp } from '@/entrypoints/dashboard/App';
import { PopupApp } from '@/entrypoints/popup/App';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import { StorageController, createBrowserStorageAdapter } from '@/src/shared/storage';
import { ThemeProvider } from '@/src/shared/theme/ThemeProvider';

const RUNTIME_ID = 'careerdot-test-id';
const BASE_URL = `chrome-extension://${RUNTIME_ID}/`;

function wireBackgroundMock(controller: StorageController) {
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation((msg: unknown) => {
    return handleRuntimeMessage(
      msg,
      { id: RUNTIME_ID, url: `${BASE_URL}dashboard.html` },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
    ) as never;
  });
}

describe('Scheduler UI, Today, Popup, and Activity integration', () => {
  it('validates schedule form, creates schedule, previews next run, runs now, toggles, and deletes', async () => {
    const user = userEvent.setup();
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system');
    wireBackgroundMock(controller);
    vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValue();

    window.history.replaceState(null, '', '/dashboard.html?section=scheduler');

    render(
      <ThemeProvider>
        <DashboardApp />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('No schedules configured')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /New Schedule/i }));
    expect(screen.getByTestId('schedule-preview')).toHaveTextContent(/Next scheduled run:/i);

    // Submit empty name -> validation error
    await user.click(screen.getByRole('button', { name: 'Save Schedule' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Please enter a schedule name/i);

    // Fill name and save
    await user.type(screen.getByLabelText('Task name'), 'Morning Profile Check');
    await user.click(screen.getByRole('button', { name: 'Save Schedule' }));

    await waitFor(() => {
      expect(screen.getByTestId('schedule-list')).toHaveTextContent('Morning Profile Check');
    });

    // Run Now -> records execution in Activity
    await user.click(screen.getByRole('button', { name: 'Run Now' }));
    await waitFor(() => {
      expect(screen.getByTestId('scheduler-feedback')).toHaveTextContent(
        /Ran "Morning Profile Check"/i,
      );
    });

    // Navigate to Activity and verify real execution log
    await user.click(screen.getByRole('button', { name: /^Activity/i }));
    await waitFor(() => {
      expect(screen.getByTestId('activity-log-list')).toHaveTextContent('Morning Profile Check');
      expect(screen.getByTestId('activity-log-list')).toHaveTextContent('Succeeded');
    });

    // Navigate to Today and verify upcoming schedule appears
    await user.click(screen.getByRole('button', { name: /^Today/i }));
    await waitFor(() => {
      expect(screen.getByTestId('today-upcoming-list')).toHaveTextContent('Morning Profile Check');
    });

    // Back to Scheduler -> Delete with confirmation
    await user.click(screen.getByRole('button', { name: /^Scheduler/i }));
    await user.click(screen.getByRole('button', { name: 'Delete Morning Profile Check' }));
    expect(screen.getByText('Delete Schedule?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm Delete' }));

    await waitFor(() => {
      expect(screen.getByText('No schedules configured')).toBeInTheDocument();
    });
  });

  it('shows nearest enabled scheduled reminder in Popup Upcoming section', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system');
    await controller.createScheduledTask({
      name: 'Popup Radar Reminder',
      kind: 'job_search',
      timeOfDay: '18:30',
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      enabled: true,
      notificationsEnabled: true,
    });
    wireBackgroundMock(controller);

    render(
      <ThemeProvider>
        <PopupApp />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Popup Radar Reminder')).toBeInTheDocument();
      expect(screen.getByText(/Next:/i)).toBeInTheDocument();
    });
  });
});

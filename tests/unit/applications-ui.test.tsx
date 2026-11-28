import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ApplicationsSection } from '@/src/features/applications/ApplicationsSection';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import { StorageController, createBrowserStorageAdapter } from '@/src/shared/storage';

const NOW = new Date(2026, 10, 28, 10, 0, 0, 0);
const RUNTIME_ID = 'careerdot-apps-ui-test';
const BASE_URL = `chrome-extension://${RUNTIME_ID}/`;

function wireRuntimeMock(controller: StorageController) {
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

describe('ApplicationsSection UI', () => {
  it('creates external application, edits status with unsaved guard, adds event & timeline note, and filters list', async () => {
    const user = userEvent.setup();
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    wireRuntimeMock(controller);

    const { job: j2 } = await controller.createJobOpportunity(
      {
        title: 'Frontend Intern',
        company: 'BetaLabs',
        url: 'https://www.naukri.com/beta-222222',
      },
      {},
      NOW,
    );
    await controller.createApplication({ jobId: j2.id, status: 'preparing' }, {}, NOW);

    let tracker = await controller.getTrackerState(NOW);
    let radar = await controller.getRadarState(NOW);
    const profile = await controller.getProfileState(NOW);

    const handleChanged = async () => {
      tracker = await controller.getTrackerState(NOW);
      radar = await controller.getRadarState(NOW);
      rerender(
        <ApplicationsSection
          loading={false}
          tracker={tracker}
          jobs={radar.jobs}
          profile={profile}
          onChanged={handleChanged}
        />,
      );
    };

    const { rerender } = render(
      <ApplicationsSection
        loading={false}
        tracker={tracker}
        jobs={radar.jobs}
        profile={profile}
        onChanged={handleChanged}
      />,
    );

    expect(screen.getByTestId('applications-list')).toHaveTextContent('Frontend Intern');

    // Create external application via modal
    await user.click(screen.getByRole('button', { name: 'New Application' }));
    await user.type(screen.getByLabelText('Role Title'), 'React Developer');
    await user.type(screen.getByLabelText('Company'), 'AlphaCorp');
    await user.type(screen.getByLabelText('Job URL'), 'https://wellfound.com/jobs/12345');
    await user.click(screen.getByRole('button', { name: 'Create Record' }));

    await waitFor(() => {
      expect(screen.getByTestId('applications-list')).toHaveTextContent('React Developer');
    });

    // Edit status -> shows Unsaved edits -> switching to Frontend Intern triggers unsaved guard
    await user.selectOptions(screen.getByLabelText('Application Status'), 'applied');
    expect(screen.getByText('Unsaved edits')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Frontend Intern/i }));
    expect(screen.getByText('Discard Unsaved Application Edits?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep Editing' }));
    await user.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(screen.getByTestId('applications-feedback')).toHaveTextContent(
        /Saved local application updates/i,
      );
    });

    // Add timeline note
    await user.type(screen.getByLabelText('Record timeline note'), 'HR scheduled screening');
    await user.click(screen.getByRole('button', { name: 'Add to Timeline' }));
    await waitFor(() => {
      expect(screen.getByTestId('application-timeline')).toHaveTextContent(
        'HR scheduled screening',
      );
    });

    // Search filter
    await user.type(screen.getByLabelText('Search applications'), 'AlphaCorp');
    expect(screen.getByTestId('applications-list')).toHaveTextContent('React Developer');
    expect(screen.getByTestId('applications-list')).not.toHaveTextContent('Frontend Intern');
  });
});

import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ProfilesSection } from '@/src/features/profile/ProfilesSection';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import { StorageController, createBrowserStorageAdapter } from '@/src/shared/storage';

const RUNTIME_ID = 'careerdot-test-id';
const BASE_URL = `chrome-extension://${RUNTIME_ID}/`;

function wireMock(controller: StorageController) {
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

describe('ProfilesSection UI', () => {
  it('saves a draft, copies fields (handling success & rejection), completes maintenance session, and logs visibility', async () => {
    const user = userEvent.setup();
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system');
    wireMock(controller);

    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    let profile = await controller.getProfileState();

    const handleChanged = async () => {
      profile = await controller.getProfileState();
      rerender(
        <ProfilesSection
          loading={false}
          profile={profile}
          tasks={[]}
          onChanged={handleChanged}
          onOpenScheduler={vi.fn()}
        />,
      );
    };

    const { rerender } = render(
      <ProfilesSection
        loading={false}
        profile={profile}
        tasks={[]}
        onChanged={handleChanged}
        onOpenScheduler={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText('Resume Headline'), 'Full-stack Engineer | React & Node');
    await user.type(
      screen.getByLabelText(/Profile Summary/i),
      'Building reliable TypeScript applications.',
    );
    await user.click(screen.getByRole('button', { name: 'Save Draft' }));

    await waitFor(() => {
      expect(screen.getByTestId('profile-feedback')).toHaveTextContent(
        /Saved local profile draft/i,
      );
    });

    // Copy headline success
    await user.click(screen.getByRole('button', { name: /Copy Headline/i }));
    expect(writeTextMock).toHaveBeenCalledWith('Full-stack Engineer | React & Node');

    // Clipboard rejection handled gracefully
    writeTextMock.mockRejectedValueOnce(new Error('Clipboard denied'));
    await user.click(screen.getByRole('button', { name: /Copy Headline/i }));
    await waitFor(() => {
      expect(screen.getByTestId('profile-feedback')).toHaveTextContent(
        /Clipboard access unavailable/i,
      );
    });

    // Start & confirm maintenance session
    await user.click(screen.getByRole('button', { name: 'Start Maintenance Review' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm Updated on Naukri' })).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Confirm Updated on Naukri' }));
    await user.click(screen.getByRole('button', { name: 'Confirm Update' }));

    await waitFor(() => {
      expect(screen.getByTestId('profile-feedback')).toHaveTextContent(
        /Recorded user-confirmed Naukri profile update/i,
      );
    });

    // Record manual visibility observation
    await user.click(screen.getByRole('radio', { name: 'Visibility Log' }));
    await user.type(screen.getByLabelText('Search appearances'), '42');
    await user.click(screen.getByRole('button', { name: 'Record Observation' }));

    await waitFor(() => {
      expect(screen.getByTestId('visibility-observations-list')).toHaveTextContent(
        'Appearances: 42',
      );
    });
  });
});

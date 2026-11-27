import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import { STORAGE_KEYS, StorageController, createBrowserStorageAdapter } from '@/src/shared/storage';
import { ThemeProvider, useTheme } from '@/src/shared/theme/ThemeProvider';
import { LEGACY_THEME_STORAGE_KEY } from '@/src/shared/theme/theme';

const RUNTIME_ID = 'careerdot-test-id';
const BASE_URL = `chrome-extension://${RUNTIME_ID}/`;

function ThemeHarness({ testId }: { testId: string }) {
  const { preference, resolved, setPreference } = useTheme();
  return (
    <div data-testid={testId}>
      <span data-testid={`${testId}-pref`}>{preference}</span>
      <span data-testid={`${testId}-resolved`}>{resolved}</span>
      <button
        type="button"
        onClick={() => {
          setPreference('dark');
        }}
      >
        {testId}-dark
      </button>
      <button
        type="button"
        onClick={() => {
          setPreference('light');
        }}
      >
        {testId}-light
      </button>
      <button
        type="button"
        onClick={() => {
          setPreference('system');
        }}
      >
        {testId}-system
      </button>
    </div>
  );
}

describe('ThemeProvider migration and cross-context synchronization', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('migrates legacy careerdot.theme.v1 preference into chrome.storage.local and clears localStorage', async () => {
    window.localStorage.setItem(LEGACY_THEME_STORAGE_KEY, 'dark');
    const controller = new StorageController(createBrowserStorageAdapter());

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

    render(
      <ThemeProvider>
        <ThemeHarness testId="dash" />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('dash-pref')).toHaveTextContent('dark');
    });
    expect(window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY)).toBeNull();
  });

  it('preserves existing canonical theme in chrome.storage.local over stale localStorage value', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('light');
    window.localStorage.setItem(LEGACY_THEME_STORAGE_KEY, 'dark');

    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation((msg: unknown) => {
      return handleRuntimeMessage(
        msg,
        { id: RUNTIME_ID, url: `${BASE_URL}popup.html` },
        RUNTIME_ID,
        BASE_URL,
        '0.1.0',
        controller,
      ) as never;
    });

    render(
      <ThemeProvider>
        <ThemeHarness testId="popup" />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('popup-pref')).toHaveTextContent('light');
    });
  });

  it('synchronizes theme changes between popup and dashboard via storage.onChanged', async () => {
    const user = userEvent.setup();
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('light');

    vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation((msg: unknown) => {
      return handleRuntimeMessage(
        msg,
        { id: RUNTIME_ID, url: `${BASE_URL}popup.html` },
        RUNTIME_ID,
        BASE_URL,
        '0.1.0',
        controller,
      ) as never;
    });

    render(
      <>
        <ThemeProvider>
          <ThemeHarness testId="popup" />
        </ThemeProvider>
        <ThemeProvider>
          <ThemeHarness testId="dashboard" />
        </ThemeProvider>
      </>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('popup-pref')).toHaveTextContent('light');
      expect(screen.getByTestId('dashboard-pref')).toHaveTextContent('light');
    });

    await user.click(screen.getByRole('button', { name: 'popup-dark' }));

    await waitFor(() => {
      expect(screen.getByTestId('popup-pref')).toHaveTextContent('dark');
      expect(screen.getByTestId('dashboard-pref')).toHaveTextContent('dark');
      expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    });
  });

  it('recovers safely to system when storage.onChanged delivers an invalid theme', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('dark');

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

    render(
      <ThemeProvider>
        <ThemeHarness testId="dash" />
      </ThemeProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('dash-pref')).toHaveTextContent('dark');
    });

    await act(async () => {
      await fakeBrowser.storage.local.set({
        [STORAGE_KEYS.SETTINGS]: { theme: 'corrupted-value' },
      });
    });

    await waitFor(() => {
      expect(screen.getByTestId('dash-pref')).toHaveTextContent('system');
    });
  });
});

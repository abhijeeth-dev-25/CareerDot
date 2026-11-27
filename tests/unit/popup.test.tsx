import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { PopupApp } from '@/entrypoints/popup/App';
import * as pingModule from '@/src/shared/messaging/ping';
import { ThemeProvider } from '@/src/shared/theme/ThemeProvider';

function renderPopup() {
  return render(
    <ThemeProvider>
      <PopupApp />
    </ThemeProvider>,
  );
}

describe('PopupApp (Phase 02.1)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders upcoming empty state, workspace quick links, and quiet footer', async () => {
    vi.spyOn(pingModule, 'sendPing').mockResolvedValue({
      ok: true,
      type: 'PONG',
      version: '0.1.0',
      timestamp: '2026-11-27T18:00:00.000Z',
    });

    renderPopup();

    expect(screen.getByText('No upcoming reminders')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByTestId('popup-status')).toHaveTextContent('Local · Private');
    });
  });

  it('shows offline indicator when background connection fails', async () => {
    vi.spyOn(pingModule, 'sendPing').mockResolvedValue({
      ok: false,
      error: 'Worker offline',
    });

    renderPopup();

    await waitFor(() => {
      expect(screen.getByTestId('popup-status')).toHaveTextContent('Workspace offline');
    });
  });

  it('deep-links from quick access actions and Open Workspace to dashboard sections', async () => {
    vi.spyOn(pingModule, 'sendPing').mockResolvedValue({
      ok: true,
      type: 'PONG',
      version: '0.1.0',
      timestamp: '2026-11-27T18:00:00.000Z',
    });
    const createTabSpy = vi.spyOn(fakeBrowser.tabs, 'create');

    const user = userEvent.setup();
    renderPopup();

    await user.click(screen.getByRole('button', { name: /Profile Manager/i }));
    await user.click(screen.getByRole('button', { name: /Job Radar/i }));
    await user.click(screen.getByRole('button', { name: /Applications/i }));
    await user.click(screen.getByRole('button', { name: 'Open Settings' }));
    await user.click(screen.getByRole('button', { name: /Open Workspace/i }));

    const urls = createTabSpy.mock.calls.map((c) => c[0].url);
    expect(urls[0]).toContain('dashboard.html?section=profiles');
    expect(urls[1]).toContain('dashboard.html?section=radar');
    expect(urls[2]).toContain('dashboard.html?section=applications');
    expect(urls[3]).toContain('dashboard.html?section=settings');
    expect(urls[4]).toMatch(/dashboard\.html$/);
  });

  it('cycles theme preference from the popup header', async () => {
    vi.spyOn(pingModule, 'sendPing').mockResolvedValue({
      ok: true,
      type: 'PONG',
      version: '0.1.0',
      timestamp: '2026-11-27T18:00:00.000Z',
    });

    const user = userEvent.setup();
    renderPopup();

    const themeBtn = screen.getByRole('button', { name: /Switch theme/i });
    await user.click(themeBtn);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    await user.click(themeBtn);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
  });
});

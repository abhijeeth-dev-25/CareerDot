import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { PopupApp } from '@/entrypoints/popup/App';
import * as pingModule from '@/src/shared/messaging/ping';

function mockPingSuccess() {
  vi.spyOn(pingModule, 'sendPing').mockResolvedValue({
    ok: true,
    type: 'PONG',
    version: '0.1.0',
    timestamp: '2026-11-27T18:00:00.000Z',
  });
}

describe('PopupApp (Foundation UI)', () => {
  it('displays connected service worker status on valid PONG', async () => {
    mockPingSuccess();

    render(<PopupApp />);

    await waitFor(() => {
      expect(screen.getByTestId('sw-status')).toHaveTextContent('Connected (v0.1.0)');
    });
    expect(screen.getByText('Foundation UI — Phase 01')).toBeInTheDocument();
  });

  it('displays error state when service worker is unreachable', async () => {
    vi.spyOn(pingModule, 'sendPing').mockRejectedValueOnce(
      new Error('Receiving end does not exist'),
    );

    render(<PopupApp />);

    await waitFor(() => {
      expect(screen.getByTestId('sw-status')).toHaveTextContent('Receiving end does not exist');
    });
  });

  it('opens the dashboard tab when Open Dashboard is clicked', async () => {
    mockPingSuccess();
    const createTabSpy = vi.spyOn(fakeBrowser.tabs, 'create');

    const user = userEvent.setup();
    render(<PopupApp />);

    await user.click(screen.getByRole('button', { name: /open dashboard/i }));

    expect(createTabSpy).toHaveBeenCalledTimes(1);
    const arg = createTabSpy.mock.calls[0]?.[0];
    expect(arg?.url).toContain('dashboard.html');
  });
});

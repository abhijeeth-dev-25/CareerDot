import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DashboardApp } from '@/entrypoints/dashboard/App';
import * as pingModule from '@/src/shared/messaging/ping';

describe('DashboardApp (Foundation UI)', () => {
  it('renders foundation notice, service worker health, and switches modules', async () => {
    vi.spyOn(pingModule, 'sendPing').mockResolvedValue({
      ok: true,
      type: 'PONG',
      version: '0.1.0',
      timestamp: '2026-11-27T18:00:00.000Z',
    });

    const user = userEvent.setup();
    render(<DashboardApp />);

    expect(screen.getByText(/Temporary Foundation UI \(Phase 01\)/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-sw-info')).toHaveTextContent('PONG');
    });

    await user.click(screen.getByRole('button', { name: /Job Radar/i }));
    expect(screen.getByRole('heading', { name: 'Job Radar' })).toBeInTheDocument();
    expect(screen.getByText('Scheduled for Phase 06')).toBeInTheDocument();
  });
});

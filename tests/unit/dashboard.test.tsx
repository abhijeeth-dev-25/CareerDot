import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DashboardApp } from '@/entrypoints/dashboard/App';
import * as pingModule from '@/src/shared/messaging/ping';
import { ThemeProvider } from '@/src/shared/theme/ThemeProvider';

function renderDashboard() {
  return render(
    <ThemeProvider>
      <DashboardApp />
    </ThemeProvider>,
  );
}

describe('DashboardApp (Phase 02.1)', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.history.replaceState(null, '', '/dashboard.html');
  });

  it('initializes from ?section= deep link and navigates across all 7 sections', async () => {
    window.history.replaceState(null, '', '/dashboard.html?section=radar');
    vi.spyOn(pingModule, 'sendPing').mockResolvedValue({
      ok: true,
      type: 'PONG',
      version: '0.1.0',
      timestamp: '2026-11-27T18:00:00.000Z',
    });

    const user = userEvent.setup();
    renderDashboard();

    expect(screen.getByRole('heading', { name: 'Job Radar' })).toBeInTheDocument();
    expect(
      screen.getByText(/Loading Job Radar|Job Radar · Local Deterministic Matching/i),
    ).toBeInTheDocument();

    const sections = ['Profiles', 'Scheduler', 'Applications', 'Activity', 'Settings', 'Today'];
    for (const label of sections) {
      await user.click(screen.getByRole('button', { name: new RegExp(`^${label}`, 'i') }));
      expect(screen.getByRole('heading', { name: label })).toBeInTheDocument();
    }

    expect(screen.getByText(/Nothing scheduled for today/i)).toBeInTheDocument();
  });

  it('renders diagnostics in Settings, switches theme, and opens/closes Privacy Guarantees dialog', async () => {
    vi.spyOn(pingModule, 'sendPing').mockResolvedValue({
      ok: true,
      type: 'PONG',
      version: '0.1.0',
      timestamp: '2026-11-27T18:00:00.000Z',
    });

    const user = userEvent.setup();
    renderDashboard();

    await user.click(screen.getByRole('button', { name: /^Settings/i }));

    await waitFor(() => {
      expect(screen.getByTestId('dashboard-sw-info')).toHaveTextContent('PONG');
    });

    await user.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    const [guaranteesBtn] = screen.getAllByRole('button', { name: /View Guarantees/i });
    expect(guaranteesBtn).toBeDefined();
    if (guaranteesBtn) {
      await user.click(guaranteesBtn);
    }
    expect(
      screen.getByRole('heading', { name: 'CareerDot Privacy Guarantees' }),
    ).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('heading', { name: 'CareerDot Privacy Guarantees' }),
    ).not.toBeInTheDocument();
  });
});

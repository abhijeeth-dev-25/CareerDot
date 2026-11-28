import { useEffect, useState } from 'react';
import {
  Briefcase,
  CalendarClock,
  ChevronRight,
  ExternalLink,
  FileText,
  Monitor,
  Moon,
  Radar,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { computeApplicationStats } from '@/src/features/applications/stats';
import { useTrackerState } from '@/src/features/applications/useTrackerState';
import { useRadarState } from '@/src/features/radar/useRadarState';
import { formatLocalDateTime } from '@/src/features/scheduler/recurrence';
import {
  getUpcomingReminders,
  useSchedulerState,
} from '@/src/features/scheduler/useSchedulerState';
import { sendPing, type PongResponse } from '@/src/shared/messaging/ping';
import { buildDashboardUrl, type DashboardSection } from '@/src/shared/navigation/sections';
import { useTheme } from '@/src/shared/theme/ThemeProvider';
import type { ThemePreference } from '@/src/shared/theme/theme';
import { BrandMark, Button, IconButton, NavigationItem, Tooltip } from '@/src/shared/ui';

type HealthState =
  | { state: 'loading' }
  | { state: 'ready'; data: PongResponse }
  | { state: 'offline'; message: string };

const NEXT_THEME: Record<ThemePreference, ThemePreference> = {
  system: 'light',
  light: 'dark',
  dark: 'system',
};

const THEME_LABEL: Record<ThemePreference, string> = {
  system: 'Theme: System',
  light: 'Theme: Light',
  dark: 'Theme: Dark',
};

export function PopupApp() {
  const { preference, setPreference } = useTheme();
  const [health, setHealth] = useState<HealthState>({ state: 'loading' });
  const { tasks } = useSchedulerState();
  const { tracker } = useTrackerState();
  const { radar } = useRadarState();
  const nextReminder = getUpcomingReminders(tasks)[0];
  const nextAppEvent = computeApplicationStats(tracker.applications, radar.jobs)
    .actionableEvents[0];

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const result = await sendPing();
      if (cancelled) return;
      if (!result.ok) {
        setHealth({ state: 'offline', message: result.error });
        return;
      }
      setHealth({ state: 'ready', data: result });
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  const openSection = async (section: DashboardSection) => {
    const url = buildDashboardUrl(section);
    await browser.tabs.create({ url });
  };

  const renderThemeIcon = () => {
    switch (preference) {
      case 'light':
        return <Sun className="h-3.5 w-3.5" aria-hidden="true" />;
      case 'dark':
        return <Moon className="h-3.5 w-3.5" aria-hidden="true" />;
      case 'system':
        return <Monitor className="h-3.5 w-3.5" aria-hidden="true" />;
    }
  };

  return (
    <main className="max-h-[520px] w-[360px] overflow-x-hidden overflow-y-auto rounded-[16px] bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <header className="flex h-12 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4">
        <div className="flex items-center gap-2.5">
          <BrandMark size={20} />
          <h1 className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
            CareerDot
          </h1>
        </div>

        <div className="flex items-center gap-0.5">
          <Tooltip content={THEME_LABEL[preference]}>
            <IconButton
              aria-label={`Switch theme (${THEME_LABEL[preference]})`}
              size="sm"
              onClick={() => {
                setPreference(NEXT_THEME[preference]);
              }}
            >
              {renderThemeIcon()}
            </IconButton>
          </Tooltip>
          <Tooltip content="Settings">
            <IconButton
              aria-label="Open Settings"
              size="sm"
              onClick={() => {
                void openSection('settings');
              }}
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
            </IconButton>
          </Tooltip>
        </div>
      </header>

      <section
        className="border-b border-[var(--border-subtle)] px-4 py-3.5"
        aria-label="Upcoming activity"
      >
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
            Upcoming
          </span>
          <button
            type="button"
            onClick={() => {
              void openSection('scheduler');
            }}
            className="cd-transition text-[11px] font-medium text-[var(--brand-accent)] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          >
            Scheduler
          </button>
        </div>
        <div className="mt-2 flex items-start gap-2.5">
          <CalendarClock
            className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-secondary)]"
            aria-hidden="true"
          />
          <div className="min-w-0">
            {nextReminder ? (
              <>
                <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                  {nextReminder.task.name}
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Next: {formatLocalDateTime(nextReminder.nextOccurrence)}
                </p>
              </>
            ) : nextAppEvent ? (
              <>
                <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                  {nextAppEvent.event.title} · {nextAppEvent.company}
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {formatLocalDateTime(new Date(nextAppEvent.event.scheduledAt))}
                  {nextAppEvent.overdue ? ' · Overdue' : ''}
                </p>
              </>
            ) : (
              <>
                <p className="text-[13px] font-medium text-[var(--text-primary)]">
                  No upcoming reminders
                </p>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Profile check-ins and follow-up reminders will appear here.
                </p>
              </>
            )}
          </div>
        </div>
      </section>

      <nav className="space-y-0.5 px-2.5 py-2.5" aria-label="Quick access">
        <p className="px-2 pb-1 text-[11px] font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
          Workspace
        </p>
        <NavigationItem
          icon={<FileText className="h-4 w-4" aria-hidden="true" />}
          label="Profile Manager"
          trailing={
            <ChevronRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
          }
          onClick={() => {
            void openSection('profiles');
          }}
        />
        <NavigationItem
          icon={<Radar className="h-4 w-4" aria-hidden="true" />}
          label="Job Radar"
          trailing={
            <ChevronRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
          }
          onClick={() => {
            void openSection('radar');
          }}
        />
        <NavigationItem
          icon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
          label="Applications"
          trailing={
            <ChevronRight className="h-3.5 w-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
          }
          onClick={() => {
            void openSection('applications');
          }}
        />
      </nav>

      <footer className="space-y-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/70 px-4 py-3">
        <Button
          variant="primary"
          size="md"
          className="w-full"
          rightIcon={<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => {
            void openSection('overview');
          }}
        >
          Open Workspace
        </Button>

        <div
          className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]"
          aria-live="polite"
        >
          <span className="inline-flex items-center gap-1.5" data-testid="popup-status">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                health.state === 'ready'
                  ? 'bg-[var(--status-success-fg)]'
                  : health.state === 'offline'
                    ? 'bg-[var(--status-danger-fg)]'
                    : 'bg-[var(--brand-accent)]'
              }`}
              aria-hidden="true"
            />
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            {health.state === 'offline' ? 'Workspace offline' : 'Local · Private'}
          </span>
          <span className="tabular-nums font-mono">
            v{health.state === 'ready' ? health.data.version : '0.1.0'}
          </span>
        </div>
      </footer>
    </main>
  );
}

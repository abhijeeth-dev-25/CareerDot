import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Briefcase,
  CalendarClock,
  ChevronRight,
  FileText,
  History,
  Menu,
  Radar,
  RefreshCw,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ApplicationsSection } from '@/src/features/applications/ApplicationsSection';
import { computeApplicationStats } from '@/src/features/applications/stats';
import { useTrackerState } from '@/src/features/applications/useTrackerState';
import { ProfilesSection } from '@/src/features/profile/ProfilesSection';
import { useProfileState } from '@/src/features/profile/useProfileState';
import { RadarSection } from '@/src/features/radar/RadarSection';
import { useRadarState } from '@/src/features/radar/useRadarState';
import { createApplicationClient } from '@/src/shared/messaging/applicationClient';
import { ActivitySection } from '@/src/features/scheduler/ActivitySection';
import { SchedulerSection } from '@/src/features/scheduler/SchedulerSection';
import { TASK_KIND_LABELS, formatLocalDateTime } from '@/src/features/scheduler/recurrence';
import {
  getUpcomingReminders,
  useSchedulerState,
} from '@/src/features/scheduler/useSchedulerState';
import { DataPrivacySection } from '@/src/features/settings/DataPrivacySection';
import { sendPing, type PongResponse } from '@/src/shared/messaging/ping';
import {
  DASHBOARD_SECTIONS,
  parseDashboardSection,
  type DashboardSection,
  type SectionGroup,
} from '@/src/shared/navigation/sections';
import { useTheme } from '@/src/shared/theme/ThemeProvider';
import type { ThemePreference } from '@/src/shared/theme/theme';
import {
  BrandMark,
  Button,
  Dialog,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  NavigationItem,
  PageHeader,
  SegmentedControl,
  StatusIndicator,
} from '@/src/shared/ui';

type WorkerState =
  | { status: 'loading' }
  | { status: 'connected'; data: PongResponse }
  | { status: 'error'; message: string };

const SECTION_ICONS: Record<DashboardSection, typeof Activity> = {
  overview: Activity,
  radar: Radar,
  profiles: FileText,
  scheduler: CalendarClock,
  applications: Briefcase,
  activity: History,
  settings: Settings,
};

export function DashboardApp() {
  const { preference, resolved, setPreference } = useTheme();
  const [activeSection, setActiveSection] = useState<DashboardSection>(() =>
    parseDashboardSection(typeof window !== 'undefined' ? window.location.search : ''),
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [workerState, setWorkerState] = useState<WorkerState>({ status: 'loading' });
  const [privacyDialogOpen, setPrivacyDialogOpen] = useState(false);
  const schedulerState = useSchedulerState();
  const profileState = useProfileState();
  const radarState = useRadarState();
  const trackerState = useTrackerState();
  const upcomingReminders = getUpcomingReminders(schedulerState.tasks);
  const appStats = computeApplicationStats(
    trackerState.tracker.applications,
    radarState.radar.jobs,
  );

  const selectSection = useCallback((section: DashboardSection) => {
    setActiveSection(section);
    setMobileNavOpen(false);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (section === 'overview') {
        url.searchParams.delete('section');
      } else {
        url.searchParams.set('section', section);
      }
      window.history.replaceState(null, '', url.toString());
    }
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setActiveSection(parseDashboardSection(window.location.search));
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
    };
  }, []);

  const refreshWorker = useCallback(async () => {
    setWorkerState({ status: 'loading' });
    const result = await sendPing();
    if (!result.ok) {
      setWorkerState({ status: 'error', message: result.error });
      return;
    }
    setWorkerState({ status: 'connected', data: result });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const result = await sendPing();
      if (cancelled) return;
      if (!result.ok) {
        setWorkerState({ status: 'error', message: result.error });
        return;
      }
      setWorkerState({ status: 'connected', data: result });
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  const currentMeta =
    DASHBOARD_SECTIONS.find((s) => s.id === activeSection) ?? DASHBOARD_SECTIONS[0];

  const renderNavGroup = (group: SectionGroup, heading?: string) => {
    const items = DASHBOARD_SECTIONS.filter((s) => s.group === group);
    return (
      <div className="space-y-0.5">
        {heading && (
          <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
            {heading}
          </p>
        )}
        {items.map((sec) => {
          const Icon = SECTION_ICONS[sec.id];
          return (
            <NavigationItem
              key={sec.id}
              icon={<Icon className="h-4 w-4" aria-hidden="true" />}
              label={sec.label}
              active={sec.id === activeSection}
              onClick={() => {
                selectSection(sec.id);
              }}
            />
          );
        })}
      </div>
    );
  };

  const renderToolbarActions = () => {
    if (activeSection === 'overview') {
      return (
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            selectSection('scheduler');
          }}
        >
          Open Scheduler
        </Button>
      );
    }
    if (activeSection === 'settings') {
      return (
        <Button
          variant="secondary"
          size="sm"
          leftIcon={<ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => {
            setPrivacyDialogOpen(true);
          }}
        >
          Privacy Guarantees
        </Button>
      );
    }
    return null;
  };

  const renderSectionContent = () => {
    switch (activeSection) {
      case 'overview':
        return (
          <div className="space-y-8">
            <section aria-labelledby="upcoming-heading">
              <div className="mb-3 flex items-center justify-between">
                <h3
                  id="upcoming-heading"
                  className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase"
                >
                  Upcoming & Reminders
                </h3>
              </div>
              {upcomingReminders.length === 0 ? (
                <EmptyState
                  icon={<CalendarClock className="h-4 w-4" aria-hidden="true" />}
                  title="Nothing scheduled for today"
                  description="Profile maintenance check-ins and application follow-up reminders will appear here once your local scheduler is configured."
                  action={
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        selectSection('scheduler');
                      }}
                    >
                      Go to Scheduler
                    </Button>
                  }
                />
              ) : (
                <ul
                  className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
                  data-testid="today-upcoming-list"
                >
                  {upcomingReminders.slice(0, 5).map(({ task, nextOccurrence }) => (
                    <li
                      key={task.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="tabular-nums font-mono text-sm font-semibold text-[var(--text-primary)]">
                          {task.timeOfDay}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {task.name}
                          </p>
                          <p className="text-xs text-[var(--text-secondary)]">
                            {TASK_KIND_LABELS[task.kind]} · {formatLocalDateTime(nextOccurrence)}
                          </p>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          selectSection('scheduler');
                        }}
                      >
                        Manage
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {appStats.actionableEvents.length > 0 && (
              <section aria-labelledby="app-events-heading">
                <div className="mb-3 flex items-center justify-between">
                  <h3
                    id="app-events-heading"
                    className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase"
                  >
                    Upcoming Interviews &amp; Follow-ups
                  </h3>
                </div>
                <ul
                  className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
                  data-testid="today-application-events"
                >
                  {appStats.actionableEvents.slice(0, 5).map((item) => (
                    <li
                      key={item.event.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {item.event.title} · {item.jobTitle} ({item.company})
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          {formatLocalDateTime(new Date(item.event.scheduledAt))}
                          {item.overdue ? ' · Overdue' : ''}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          selectSection('applications');
                        }}
                      >
                        Open
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section aria-labelledby="career-areas-heading">
              <h3
                id="career-areas-heading"
                className="mb-3 text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase"
              >
                Career Organization
              </h3>
              <ul className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
                {DASHBOARD_SECTIONS.filter((s) =>
                  ['profiles', 'radar', 'applications'].includes(s.id),
                ).map((sec) => {
                  const Icon = SECTION_ICONS[sec.id];
                  return (
                    <li key={sec.id}>
                      <button
                        type="button"
                        onClick={() => {
                          selectSection(sec.id);
                        }}
                        className="cd-transition flex w-full items-center justify-between gap-4 px-4 py-3 text-left hover:bg-[var(--bg-selected)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-sidebar)] text-[var(--brand-accent)]">
                            <Icon className="h-4 w-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                              {sec.label}
                            </p>
                            <p className="truncate text-xs text-[var(--text-secondary)]">
                              {sec.description}
                            </p>
                          </div>
                        </div>
                        <ChevronRight
                          className="h-4 w-4 shrink-0 text-[var(--text-secondary)]"
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        );

      case 'radar':
        return (
          <RadarSection
            loading={radarState.loading}
            radar={radarState.radar}
            profile={profileState.profile}
            applications={trackerState.tracker.applications}
            onChanged={radarState.refresh}
            onOpenScheduler={() => {
              selectSection('scheduler');
            }}
            onOpenProfiles={() => {
              selectSection('profiles');
            }}
            onTrackApplication={async (job) => {
              const activeDraft =
                profileState.profile.drafts.find(
                  (d) => d.id === profileState.profile.activeDraftId,
                ) ?? profileState.profile.drafts[0];
              const res = await createApplicationClient({
                jobId: job.id,
                status: 'preparing',
                source: 'job_radar',
                ...(activeDraft ? { profileDraftId: activeDraft.id } : {}),
                ...(activeDraft?.resumeReference
                  ? { resumeReference: activeDraft.resumeReference }
                  : {}),
              });
              if (!res.ok) {
                throw new Error(res.error);
              }
              await trackerState.refresh();
              selectSection('applications');
            }}
            onOpenApplications={() => {
              selectSection('applications');
            }}
          />
        );

      case 'profiles':
        return (
          <ProfilesSection
            loading={profileState.loading}
            profile={profileState.profile}
            tasks={schedulerState.tasks}
            onChanged={profileState.refresh}
            onOpenScheduler={() => {
              selectSection('scheduler');
            }}
          />
        );

      case 'scheduler':
        return (
          <SchedulerSection
            loading={schedulerState.loading}
            tasks={schedulerState.tasks}
            onChanged={schedulerState.refresh}
          />
        );

      case 'applications':
        return (
          <ApplicationsSection
            loading={trackerState.loading}
            tracker={trackerState.tracker}
            jobs={radarState.radar.jobs}
            profile={profileState.profile}
            onChanged={async () => {
              await Promise.all([trackerState.refresh(), radarState.refresh()]);
            }}
          />
        );

      case 'activity':
        return <ActivitySection loading={schedulerState.loading} logs={schedulerState.logs} />;

      case 'settings':
        return (
          <div className="space-y-8">
            <section aria-labelledby="appearance-heading">
              <h3
                id="appearance-heading"
                className="mb-3 text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase"
              >
                Appearance
              </h3>
              <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                  <div>
                    <p className="text-[13px] font-medium text-[var(--text-primary)]">Theme</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Currently using {resolved} appearance.
                    </p>
                  </div>
                  <SegmentedControl<ThemePreference>
                    label="Theme"
                    value={preference}
                    onChange={setPreference}
                    options={[
                      { value: 'system', label: 'System' },
                      { value: 'light', label: 'Light' },
                      { value: 'dark', label: 'Dark' },
                    ]}
                  />
                </div>
                <div className="px-4 py-2.5 text-xs text-[var(--text-secondary)]">
                  Theme preference is saved in local extension storage and synchronized across popup
                  and dashboard.
                </div>
              </div>
            </section>

            <DataPrivacySection
              onOpenGuarantees={() => {
                setPrivacyDialogOpen(true);
              }}
            />

            <section aria-labelledby="diagnostics-heading">
              <div className="mb-3 flex items-center justify-between gap-2">
                <h3
                  id="diagnostics-heading"
                  className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase"
                >
                  Diagnostics
                </h3>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={() => {
                    void refreshWorker();
                  }}
                >
                  Check Connection
                </Button>
              </div>

              <div aria-live="polite">
                {workerState.status === 'loading' && (
                  <LoadingState label="Checking extension background service…" />
                )}
                {workerState.status === 'error' && (
                  <ErrorState
                    title="Background service unavailable"
                    message={workerState.message}
                    action={
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          void refreshWorker();
                        }}
                      >
                        Retry
                      </Button>
                    }
                  />
                )}
                {workerState.status === 'connected' && (
                  <dl
                    className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs"
                    data-testid="dashboard-sw-info"
                  >
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <dt className="text-[var(--text-secondary)]">Service Worker</dt>
                      <dd>
                        <StatusIndicator tone="success" label={workerState.data.type} />
                      </dd>
                    </div>
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <dt className="text-[var(--text-secondary)]">Extension Version</dt>
                      <dd className="tabular-nums font-mono text-[var(--text-primary)]">
                        {workerState.data.version}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <dt className="text-[var(--text-secondary)]">Last Checked</dt>
                      <dd className="tabular-nums font-mono text-[var(--text-primary)]">
                        {workerState.data.timestamp}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            </section>

            <Dialog
              open={privacyDialogOpen}
              onClose={() => {
                setPrivacyDialogOpen(false);
              }}
              title="CareerDot Privacy Guarantees"
              description="Local-first Manifest V3 architecture"
              footer={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setPrivacyDialogOpen(false);
                  }}
                >
                  Done
                </Button>
              }
            >
              <ul className="list-disc space-y-1.5 pl-4 text-xs">
                <li>All data remains on your device unless you explicitly export it.</li>
                <li>No passwords, authentication cookies, or access tokens are ever stored.</li>
                <li>No runtime AI/LLM calls, paid APIs, or external analytics.</li>
                <li>Browser permissions are requested incrementally only when required.</li>
              </ul>
            </Dialog>
          </div>
        );
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] md:flex-row">
      <div className="flex h-12 items-center justify-between border-b border-[var(--border-default)] bg-[var(--bg-sidebar)] px-4 md:hidden">
        <div className="flex items-center gap-2">
          <BrandMark size={20} className="text-[var(--text-primary)]" />
          <span className="text-[14px] font-semibold tracking-tight">CareerDot</span>
        </div>
        <IconButton
          aria-label={mobileNavOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileNavOpen}
          size="sm"
          onClick={() => {
            setMobileNavOpen((prev) => !prev);
          }}
        >
          {mobileNavOpen ? (
            <X className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Menu className="h-4 w-4" aria-hidden="true" />
          )}
        </IconButton>
      </div>

      <aside
        className={`${
          mobileNavOpen ? 'flex' : 'hidden'
        } w-full shrink-0 flex-col border-b border-[var(--border-default)] bg-[var(--bg-sidebar)] px-3 py-3 md:flex md:w-[228px] md:border-r md:border-b-0`}
      >
        <div className="mb-4 hidden h-9 items-center gap-2.5 px-2 md:flex">
          <BrandMark size={22} />
          <h1 className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
            CareerDot
          </h1>
        </div>

        <nav aria-label="Workspace sections" className="flex flex-1 flex-col gap-5">
          {renderNavGroup('workspace', 'Workspace')}
          {renderNavGroup('planning', 'Planning')}
          <div className="mt-auto border-t border-[var(--border-subtle)] pt-3">
            {renderNavGroup('system')}
          </div>
        </nav>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-6 sm:px-10">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            {currentMeta?.label ?? 'Today'}
          </span>
          <div className="flex items-center gap-2">{renderToolbarActions()}</div>
        </div>

        <main className="min-w-0 flex-1 px-6 py-7 sm:px-10 sm:py-8">
          <div className="mx-auto max-w-4xl space-y-6">
            <PageHeader
              title={currentMeta?.label ?? 'Today'}
              description={currentMeta?.description}
            />
            {renderSectionContent()}
          </div>
        </main>
      </div>
    </div>
  );
}

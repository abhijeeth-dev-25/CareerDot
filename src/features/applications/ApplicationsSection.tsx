import { useMemo, useState } from 'react';
import {
  Briefcase,
  CalendarPlus,
  Check,
  Download,
  ExternalLink,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { formatLocalDateTime } from '@/src/features/scheduler/recurrence';
import {
  addApplicationEventClient,
  addApplicationTimelineNoteClient,
  createApplicationClient,
  deleteApplicationClient,
  updateApplicationClient,
  updateApplicationEventClient,
} from '@/src/shared/messaging/applicationClient';
import { createJobOpportunityClient } from '@/src/shared/messaging/radarClient';
import {
  SafeHttpUrlSchema,
  type ApplicationEventKind,
  type ApplicationRecord,
  type ApplicationSource,
  type ApplicationStatus,
  type JobOpportunity,
  type ProfileCollection,
  type TrackerCollection,
} from '@/src/shared/storage';
import {
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  LoadingState,
  SegmentedControl,
  Select,
  StatusIndicator,
} from '@/src/shared/ui';
import {
  ACTIVE_APPLICATION_STATUSES,
  CLOSED_APPLICATION_STATUSES,
  computeApplicationStats,
  exportApplicationsCsv,
} from './stats';

export interface ApplicationsSectionProps {
  loading: boolean;
  tracker: TrackerCollection;
  jobs: JobOpportunity[];
  profile: ProfileCollection;
  onChanged: () => Promise<void>;
}

const STATUS_LABELS: Record<ApplicationStatus, string> = {
  preparing: 'Preparing',
  applied: 'Applied',
  assessment: 'Assessment',
  interview: 'Interview',
  offer: 'Offer',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
};

const STATUS_TONE: Record<
  ApplicationStatus,
  'neutral' | 'info' | 'success' | 'warning' | 'danger'
> = {
  preparing: 'neutral',
  applied: 'info',
  assessment: 'info',
  interview: 'warning',
  offer: 'success',
  rejected: 'danger',
  withdrawn: 'neutral',
};

interface AppEditForm {
  id: string;
  status: ApplicationStatus;
  nextAction: string;
  followUpDate: string;
  resumeReference: string;
  notes: string;
}

function appToForm(app: ApplicationRecord): AppEditForm {
  return {
    id: app.id,
    status: app.status,
    nextAction: app.nextAction ?? '',
    followUpDate: app.followUpDate ? app.followUpDate.slice(0, 10) : '',
    resumeReference: app.resumeReference ?? '',
    notes: app.notes ?? '',
  };
}

function formsEqual(a: AppEditForm, b: AppEditForm): boolean {
  return (
    a.id === b.id &&
    a.status === b.status &&
    a.nextAction === b.nextAction &&
    a.followUpDate === b.followUpDate &&
    a.resumeReference === b.resumeReference &&
    a.notes === b.notes
  );
}

export function ApplicationsSection({
  loading,
  tracker,
  jobs,
  profile,
  onChanged,
}: ApplicationsSectionProps) {
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(
    null,
  );
  const [modalError, setModalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Filters & selection
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ApplicationStatus>('all');
  const [stateFilter, setStateFilter] = useState<'all' | 'active' | 'closed'>('all');
  const [sortBy, setSortBy] = useState<'updated' | 'applied'>('updated');
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);

  // Dirty-guarded editor state
  const [draftEdits, setDraftEdits] = useState<AppEditForm | null>(null);
  const [pendingSwitchAppId, setPendingSwitchAppId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ApplicationRecord | null>(null);

  // Timeline note
  const [timelineKind, setTimelineKind] = useState<'recruiter_response' | 'note'>(
    'recruiter_response',
  );
  const [timelineNote, setTimelineNote] = useState('');

  // New application modal
  const [newAppOpen, setNewAppOpen] = useState(false);
  const [newAppMode, setNewAppMode] = useState<'radar' | 'external'>('radar');
  const [selectedRadarJobId, setSelectedRadarJobId] = useState('');
  const [extTitle, setExtTitle] = useState('');
  const [extCompany, setExtCompany] = useState('');
  const [extUrl, setExtUrl] = useState('');
  const [extLocation, setExtLocation] = useState('');
  const [newStatus, setNewStatus] = useState<ApplicationStatus>('preparing');
  const [newSource, setNewSource] = useState<ApplicationSource>('job_radar');
  const [newNotes, setNewNotes] = useState('');

  // Add event modal
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [evKind, setEvKind] = useState<ApplicationEventKind>('interview');
  const [evTitle, setEvTitle] = useState('');
  const [evDateTime, setEvDateTime] = useState('');
  const [evMeetingUrl, setEvMeetingUrl] = useState('');
  const [evLocation, setEvLocation] = useState('');
  const [evNotes, setEvNotes] = useState('');
  const [evCreateReminder, setEvCreateReminder] = useState(true);

  const jobMap = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  const stats = useMemo(
    () => computeApplicationStats(tracker.applications, jobs),
    [tracker.applications, jobs],
  );

  const filteredApps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = tracker.applications.filter((app) => {
      if (statusFilter !== 'all' && app.status !== statusFilter) {
        return false;
      }
      const isActive = ACTIVE_APPLICATION_STATUSES.has(app.status);
      if (stateFilter === 'active' && !isActive) return false;
      if (stateFilter === 'closed' && isActive) return false;

      if (q) {
        const job = jobMap.get(app.jobId);
        const hay =
          `${job?.title ?? ''} ${job?.company ?? ''} ${app.notes ?? ''} ${app.nextAction ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'applied') {
        const aMs = a.appliedAt ? new Date(a.appliedAt).getTime() : 0;
        const bMs = b.appliedAt ? new Date(b.appliedAt).getTime() : 0;
        return bMs - aMs;
      }
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    return list;
  }, [tracker.applications, jobMap, searchQuery, statusFilter, stateFilter, sortBy]);

  const selectedApp = useMemo(
    () =>
      filteredApps.find((a) => a.id === selectedAppId) ??
      tracker.applications.find((a) => a.id === selectedAppId) ??
      filteredApps[0] ??
      null,
    [filteredApps, tracker.applications, selectedAppId],
  );

  const baselineForm = useMemo(() => (selectedApp ? appToForm(selectedApp) : null), [selectedApp]);
  const editForm =
    draftEdits && baselineForm && draftEdits.id === baselineForm.id ? draftEdits : baselineForm;
  const isDirty = Boolean(
    draftEdits &&
    baselineForm &&
    draftEdits.id === baselineForm.id &&
    !formsEqual(draftEdits, baselineForm),
  );

  const updateEditForm = (updater: (prev: AppEditForm) => AppEditForm) => {
    if (!editForm) return;
    setDraftEdits(updater(editForm));
  };

  const untrackedJobs = useMemo(() => {
    const trackedIds = new Set(tracker.applications.map((a) => a.jobId));
    return jobs.filter((j) => !trackedIds.has(j.id) && j.lifecycleStatus !== 'archived');
  }, [jobs, tracker.applications]);

  const handleSaveChanges = async () => {
    if (!selectedApp || !editForm) return;
    setBusy(true);
    const followUpIso = editForm.followUpDate.trim()
      ? new Date(`${editForm.followUpDate.trim()}T09:00:00`).toISOString()
      : '';
    const res = await updateApplicationClient({
      id: selectedApp.id,
      status: editForm.status,
      nextAction: editForm.nextAction.trim(),
      followUpDate: followUpIso,
      resumeReference: editForm.resumeReference.trim(),
      notes: editForm.notes.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.error });
      return;
    }
    setDraftEdits(null);
    setFeedback({ kind: 'success', message: 'Saved local application updates.' });
    await onChanged();
  };

  const handleCreateApplication = async () => {
    const activeDraft =
      profile.drafts.find((d) => d.id === profile.activeDraftId) ?? profile.drafts[0];
    setBusy(true);
    let targetJobId = selectedRadarJobId;

    if (newAppMode === 'external') {
      if (!extTitle.trim() || !extCompany.trim() || !extUrl.trim()) {
        setBusy(false);
        setModalError('Role title, company, and URL are required.');
        return;
      }
      if (!SafeHttpUrlSchema.safeParse(extUrl.trim()).success) {
        setBusy(false);
        setModalError('Enter a valid http: or https: URL without embedded credentials.');
        return;
      }
      const jobRes = await createJobOpportunityClient({
        title: extTitle.trim(),
        company: extCompany.trim(),
        url: extUrl.trim(),
        ...(extLocation.trim() ? { location: extLocation.trim() } : {}),
      });
      if (!jobRes.ok) {
        setBusy(false);
        setModalError(jobRes.error);
        return;
      }
      const createdJob = jobRes.data.jobs.at(-1);
      if (!createdJob) {
        setBusy(false);
        setModalError('Unable to locate created job record.');
        return;
      }
      targetJobId = createdJob.id;
    } else if (!targetJobId) {
      targetJobId = untrackedJobs[0]?.id ?? '';
    }

    if (!targetJobId) {
      setBusy(false);
      setModalError('Select a Job Radar opportunity or record an external role.');
      return;
    }

    const res = await createApplicationClient({
      jobId: targetJobId,
      status: newStatus,
      source: newAppMode === 'external' ? newSource : 'job_radar',
      ...(activeDraft ? { profileDraftId: activeDraft.id } : {}),
      ...(activeDraft?.resumeReference ? { resumeReference: activeDraft.resumeReference } : {}),
      ...(newNotes.trim() ? { notes: newNotes.trim() } : {}),
    });
    setBusy(false);

    if (!res.ok) {
      setModalError(res.error);
      return;
    }
    setModalError(null);
    setNewAppOpen(false);
    setExtTitle('');
    setExtCompany('');
    setExtUrl('');
    setExtLocation('');
    setNewNotes('');
    setFeedback({ kind: 'success', message: 'Added application record.' });
    await onChanged();
  };

  const handleAddEvent = async () => {
    if (!selectedApp) return;
    if (!evTitle.trim() || !evDateTime.trim()) {
      setModalError('Event title and date/time are required.');
      return;
    }
    const parsedDate = new Date(evDateTime);
    if (Number.isNaN(parsedDate.getTime())) {
      setModalError('Enter a valid event date and time.');
      return;
    }
    if (evMeetingUrl.trim() && !SafeHttpUrlSchema.safeParse(evMeetingUrl.trim()).success) {
      setModalError('Meeting URL must be a valid http: or https: URL without credentials.');
      return;
    }

    setBusy(true);
    const res = await addApplicationEventClient({
      applicationId: selectedApp.id,
      kind: evKind,
      title: evTitle.trim(),
      scheduledAt: parsedDate.toISOString(),
      ...(evMeetingUrl.trim() ? { meetingUrl: evMeetingUrl.trim() } : {}),
      ...(evLocation.trim() ? { location: evLocation.trim() } : {}),
      ...(evNotes.trim() ? { notes: evNotes.trim() } : {}),
      createReminder: evCreateReminder,
    });
    setBusy(false);
    if (!res.ok) {
      setModalError(res.error);
      return;
    }
    setModalError(null);
    setEventModalOpen(false);
    setEvTitle('');
    setEvDateTime('');
    setEvMeetingUrl('');
    setEvLocation('');
    setEvNotes('');
    setFeedback({
      kind: 'success',
      message: evCreateReminder ? 'Recorded event and local reminder.' : 'Recorded event.',
    });
    await onChanged();
  };

  const handleExportCsv = () => {
    const csv = exportApplicationsCsv(tracker.applications, jobs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `careerdot-applications-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setFeedback({ kind: 'success', message: 'Exported applications CSV.' });
  };

  if (loading) {
    return <LoadingState label="Loading Application Tracker…" />;
  }

  return (
    <div className="space-y-5">
      {/* Derived Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span>
            <strong className="font-mono text-[var(--text-primary)]">{stats.total}</strong>{' '}
            <span className="text-[var(--text-secondary)]">Total</span>
          </span>
          <span>
            <strong className="font-mono text-[var(--text-primary)]">{stats.active}</strong>{' '}
            <span className="text-[var(--text-secondary)]">Active</span>
          </span>
          <span>
            <strong className="font-mono text-[var(--text-primary)]">{stats.submitted}</strong>{' '}
            <span className="text-[var(--text-secondary)]">Submitted</span>
          </span>
          <span>
            <strong className="font-mono text-[var(--text-primary)]">
              {stats.upcomingInterviews}
            </strong>{' '}
            <span className="text-[var(--text-secondary)]">Interviews</span>
          </span>
          <span>
            <strong className="font-mono text-[var(--text-primary)]">{stats.dueFollowUps}</strong>{' '}
            <span className="text-[var(--text-secondary)]">Due Follow-ups</span>
          </span>
          <span>
            <strong className="font-mono text-[var(--text-primary)]">{stats.offers}</strong>{' '}
            <span className="text-[var(--text-secondary)]">Offers</span>
          </span>
          <span>
            <strong className="font-mono text-[var(--text-primary)]">{stats.rejections}</strong>{' '}
            <span className="text-[var(--text-secondary)]">Rejections</span>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tracker.applications.length > 0 && (
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={handleExportCsv}
            >
              Export CSV
            </Button>
          )}
          <Button
            size="sm"
            variant="primary"
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              setNewAppMode(untrackedJobs.length > 0 ? 'radar' : 'external');
              setSelectedRadarJobId(untrackedJobs[0]?.id ?? '');
              setNewAppOpen(true);
            }}
          >
            New Application
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5"
          aria-live="polite"
          data-testid="applications-feedback"
        >
          <StatusIndicator
            tone={feedback.kind === 'success' ? 'success' : 'danger'}
            label={feedback.message}
          />
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="grid gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 sm:grid-cols-4">
        <Input
          label="Search applications"
          aria-label="Search applications"
          value={searchQuery}
          onChange={(e) => {
            setSearchQuery(e.target.value);
          }}
          placeholder="Role, company, notes..."
        />
        <Select
          label="Status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'all' | ApplicationStatus);
          }}
          options={[
            { value: 'all', label: 'All statuses' },
            { value: 'preparing', label: 'Preparing' },
            { value: 'applied', label: 'Applied' },
            { value: 'assessment', label: 'Assessment' },
            { value: 'interview', label: 'Interview' },
            { value: 'offer', label: 'Offer' },
            { value: 'rejected', label: 'Rejected' },
            { value: 'withdrawn', label: 'Withdrawn' },
          ]}
        />
        <Select
          label="Active / Closed"
          value={stateFilter}
          onChange={(e) => {
            setStateFilter(e.target.value as 'all' | 'active' | 'closed');
          }}
          options={[
            { value: 'all', label: 'All records' },
            { value: 'active', label: 'Active only' },
            { value: 'closed', label: 'Closed only' },
          ]}
        />
        <Select
          label="Sort by"
          value={sortBy}
          onChange={(e) => {
            setSortBy(e.target.value as 'updated' | 'applied');
          }}
          options={[
            { value: 'updated', label: 'Recently updated' },
            { value: 'applied', label: 'Applied date' },
          ]}
        />
      </div>

      {filteredApps.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-4 w-4" aria-hidden="true" />}
          title="No tracked applications"
          description="Track an opportunity from Job Radar or record an external application manually."
          action={
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setNewAppMode(untrackedJobs.length > 0 ? 'radar' : 'external');
                setSelectedRadarJobId(untrackedJobs[0]?.id ?? '');
                setNewAppOpen(true);
              }}
            >
              New Application
            </Button>
          }
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
          {/* Application List */}
          <ul
            className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
            data-testid="applications-list"
          >
            {filteredApps.map((app) => {
              const job = jobMap.get(app.jobId);
              const isSelected = selectedApp?.id === app.id;
              return (
                <li key={app.id} className={isSelected ? 'bg-[var(--bg-selected)]' : ''}>
                  <button
                    type="button"
                    className="flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)]"
                    onClick={() => {
                      if (app.id === selectedApp?.id) return;
                      if (isDirty) {
                        setPendingSwitchAppId(app.id);
                        return;
                      }
                      setDraftEdits(null);
                      setSelectedAppId(app.id);
                    }}
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                        {job?.title ?? 'Tracked Opportunity'}
                      </p>
                      <p className="truncate text-xs text-[var(--text-secondary)]">
                        {job?.company ?? 'Unknown Company'}
                        {app.appliedAt
                          ? ` · Applied ${app.appliedAt.slice(0, 10)}`
                          : ' · Not yet submitted'}
                      </p>
                      <StatusIndicator
                        tone={STATUS_TONE[app.status]}
                        label={STATUS_LABELS[app.status]}
                      />
                    </div>
                    <span className="shrink-0 text-[11px] text-[var(--text-secondary)]">
                      {app.events.filter((e) => e.status === 'upcoming').length > 0
                        ? `${String(app.events.filter((e) => e.status === 'upcoming').length)} event(s)`
                        : ''}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {/* Detail View */}
          {selectedApp && editForm && (
            <div
              className="space-y-4 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-xs"
              data-testid="application-detail"
            >
              <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      {jobMap.get(selectedApp.jobId)?.title ?? 'Tracked Opportunity'}
                    </h3>
                    {isDirty && <StatusIndicator tone="warning" label="Unsaved edits" />}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {jobMap.get(selectedApp.jobId)?.company ?? 'Unknown Company'} · Source:{' '}
                    {selectedApp.source}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {jobMap.get(selectedApp.jobId)?.url && (
                    <Button
                      size="sm"
                      variant="secondary"
                      rightIcon={<ExternalLink className="h-3 w-3" aria-hidden="true" />}
                      onClick={() => {
                        const url = jobMap.get(selectedApp.jobId)?.url;
                        if (url) {
                          void browser.tabs.create({ url });
                        }
                      }}
                    >
                      Open Destination
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busy}
                    disabled={!isDirty}
                    onClick={() => {
                      void handleSaveChanges();
                    }}
                  >
                    Save Changes
                  </Button>
                  <IconButton
                    aria-label="Delete application"
                    size="sm"
                    onClick={() => {
                      setDeleteTarget(selectedApp);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </IconButton>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <Select
                  label="Application Status"
                  value={editForm.status}
                  onChange={(e) => {
                    updateEditForm((p) => ({
                      ...p,
                      status: e.target.value as ApplicationStatus,
                    }));
                  }}
                  options={Object.entries(STATUS_LABELS).map(([value, label]) => ({
                    value,
                    label,
                  }))}
                />
                <Input
                  label="Follow-up Date"
                  type="date"
                  value={editForm.followUpDate}
                  onChange={(e) => {
                    updateEditForm((p) => ({ ...p, followUpDate: e.target.value }));
                  }}
                />
                <Input
                  label="Next Action"
                  value={editForm.nextAction}
                  onChange={(e) => {
                    updateEditForm((p) => ({ ...p, nextAction: e.target.value }));
                  }}
                  placeholder="e.g., Prepare React system design notes"
                />
                <Input
                  label="Resume Reference"
                  value={editForm.resumeReference}
                  onChange={(e) => {
                    updateEditForm((p) => ({ ...p, resumeReference: e.target.value }));
                  }}
                  placeholder="e.g., Resume_2026_v3.pdf"
                />
              </div>
              {CLOSED_APPLICATION_STATUSES.has(editForm.status) && (
                <p className="rounded border border-[var(--border-default)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--text-secondary)]">
                  <strong>{STATUS_LABELS[editForm.status]}</strong> is a closed status. Saving a
                  closed status automatically cancels upcoming interview/follow-up events and
                  disables their linked reminders.
                </p>
              )}

              <div className="space-y-1">
                <label
                  htmlFor="app-notes-input"
                  className="text-xs font-medium text-[var(--text-primary)]"
                >
                  Application Notes
                </label>
                <textarea
                  id="app-notes-input"
                  rows={3}
                  value={editForm.notes}
                  onChange={(e) => {
                    updateEditForm((p) => ({ ...p, notes: e.target.value }));
                  }}
                  className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                />
              </div>

              {/* Interviews & Follow-ups */}
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                <div className="flex items-center justify-between">
                  <p className="font-medium text-[var(--text-primary)]">
                    Interviews &amp; Follow-ups
                  </p>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={CLOSED_APPLICATION_STATUSES.has(selectedApp.status)}
                    leftIcon={<CalendarPlus className="h-3 w-3" aria-hidden="true" />}
                    onClick={() => {
                      setModalError(null);
                      setEventModalOpen(true);
                    }}
                  >
                    Add Event
                  </Button>
                </div>
                {selectedApp.events.length === 0 ? (
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    No interviews or follow-up events scheduled yet.
                  </p>
                ) : (
                  <ul className="space-y-1.5" data-testid="application-events-list">
                    {selectedApp.events.map((ev) => {
                      const isOverdue = stats.actionableEvents.some(
                        (item) => item.event.id === ev.id && item.overdue,
                      );
                      return (
                        <li
                          key={ev.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--border-subtle)] px-2.5 py-2"
                        >
                          <div>
                            <p className="font-medium text-[var(--text-primary)]">
                              {ev.title} · {ev.kind === 'interview' ? 'Interview' : 'Follow-up'}
                            </p>
                            <p className="font-mono text-[11px] text-[var(--text-secondary)]">
                              {formatLocalDateTime(new Date(ev.scheduledAt))}
                              {isOverdue ? ' · Overdue' : ` · ${ev.status}`}
                            </p>
                          </div>
                          {ev.status === 'upcoming' && (
                            <div className="flex items-center gap-1">
                              <IconButton
                                aria-label={`Complete ${ev.title}`}
                                size="sm"
                                onClick={() => {
                                  void updateApplicationEventClient({
                                    applicationId: selectedApp.id,
                                    eventId: ev.id,
                                    status: 'completed',
                                  }).then(async (res) => {
                                    if (!res.ok) {
                                      setFeedback({ kind: 'error', message: res.error });
                                      return;
                                    }
                                    await onChanged();
                                  });
                                }}
                              >
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              </IconButton>
                              <IconButton
                                aria-label={`Cancel ${ev.title}`}
                                size="sm"
                                onClick={() => {
                                  void updateApplicationEventClient({
                                    applicationId: selectedApp.id,
                                    eventId: ev.id,
                                    status: 'cancelled',
                                  }).then(async (res) => {
                                    if (!res.ok) {
                                      setFeedback({ kind: 'error', message: res.error });
                                      return;
                                    }
                                    await onChanged();
                                  });
                                }}
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                              </IconButton>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              {/* Timeline */}
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                <p className="font-medium text-[var(--text-primary)]">Application Timeline</p>
                <div className="flex flex-wrap gap-2">
                  <Select
                    label="Log type"
                    aria-label="Timeline log type"
                    value={timelineKind}
                    onChange={(e) => {
                      setTimelineKind(e.target.value as 'recruiter_response' | 'note');
                    }}
                    options={[
                      { value: 'recruiter_response', label: 'Recruiter response' },
                      { value: 'note', label: 'Timeline note' },
                    ]}
                  />
                  <div className="min-w-[180px] flex-1">
                    <Input
                      label="Record event"
                      aria-label="Record timeline note"
                      value={timelineNote}
                      onChange={(e) => {
                        setTimelineNote(e.target.value);
                      }}
                      placeholder="e.g., Recruiter emailed for screening call"
                    />
                  </div>
                  <div className="flex items-end">
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={busy || !timelineNote.trim()}
                      onClick={() => {
                        void addApplicationTimelineNoteClient(
                          selectedApp.id,
                          timelineKind,
                          timelineNote,
                        ).then(async (res) => {
                          if (!res.ok) {
                            setFeedback({ kind: 'error', message: res.error });
                            return;
                          }
                          setTimelineNote('');
                          await onChanged();
                        });
                      }}
                    >
                      Add to Timeline
                    </Button>
                  </div>
                </div>
                <ul className="space-y-1 text-[11px]" data-testid="application-timeline">
                  {[...selectedApp.statusHistory].reverse().map((entry, idx) => (
                    <li key={idx} className="text-[var(--text-secondary)]">
                      <span className="font-mono text-[var(--text-primary)]">
                        {formatLocalDateTime(new Date(entry.changedAt))}
                      </span>{' '}
                      · <strong>{STATUS_LABELS[entry.status]}</strong>
                      {entry.note ? ` — ${entry.note}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      )}

      {/* New Application Dialog */}
      <Dialog
        open={newAppOpen}
        onClose={() => {
          setModalError(null);
          setNewAppOpen(false);
        }}
        title="Track Application"
        description="Link a Job Radar opportunity or record an external application."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setModalError(null);
                setNewAppOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={busy}
              onClick={() => {
                void handleCreateApplication();
              }}
            >
              Create Record
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          {modalError && (
            <div role="alert">
              <StatusIndicator tone="danger" label={modalError} />
            </div>
          )}
          <SegmentedControl<'radar' | 'external'>
            label="Application source mode"
            value={newAppMode}
            onChange={setNewAppMode}
            options={[
              { value: 'radar', label: 'From Job Radar' },
              { value: 'external', label: 'Record External' },
            ]}
          />
          {newAppMode === 'radar' ? (
            untrackedJobs.length === 0 ? (
              <p className="text-[var(--text-secondary)]">
                All active Job Radar jobs are already tracked. Switch to &ldquo;Record
                External&rdquo; to add a new role.
              </p>
            ) : (
              <Select
                label="Job Radar Opportunity"
                value={selectedRadarJobId}
                onChange={(e) => {
                  setSelectedRadarJobId(e.target.value);
                }}
                options={untrackedJobs.map((j) => ({
                  value: j.id,
                  label: `${j.title} — ${j.company}`,
                }))}
              />
            )
          ) : (
            <div className="space-y-2">
              <Input
                label="Role Title"
                value={extTitle}
                onChange={(e) => {
                  setExtTitle(e.target.value);
                }}
              />
              <Input
                label="Company"
                value={extCompany}
                onChange={(e) => {
                  setExtCompany(e.target.value);
                }}
              />
              <Input
                label="Job URL"
                value={extUrl}
                onChange={(e) => {
                  setExtUrl(e.target.value);
                }}
              />
              <Input
                label="Location (optional)"
                value={extLocation}
                onChange={(e) => {
                  setExtLocation(e.target.value);
                }}
              />
            </div>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <Select
              label="Initial Status"
              value={newStatus}
              onChange={(e) => {
                setNewStatus(e.target.value as ApplicationStatus);
              }}
              options={[
                { value: 'preparing', label: 'Preparing (not yet submitted)' },
                { value: 'applied', label: 'Applied (user-confirmed)' },
                { value: 'assessment', label: 'Assessment' },
                { value: 'interview', label: 'Interview' },
              ]}
            />
            {newAppMode === 'external' && (
              <Select
                label="Application Source"
                value={newSource}
                onChange={(e) => {
                  setNewSource(e.target.value as ApplicationSource);
                }}
                options={[
                  { value: 'manual_external', label: 'Manual / External' },
                  { value: 'company_career', label: 'Company Career Page' },
                  { value: 'naukri', label: 'Naukri' },
                  { value: 'linkedin', label: 'LinkedIn' },
                  { value: 'wellfound', label: 'Wellfound' },
                  { value: 'indeed', label: 'Indeed' },
                ]}
              />
            )}
          </div>
          <Input
            label="Notes (optional)"
            value={newNotes}
            onChange={(e) => {
              setNewNotes(e.target.value);
            }}
          />
        </div>
      </Dialog>

      {/* Add Event Dialog */}
      <Dialog
        open={eventModalOpen}
        onClose={() => {
          setModalError(null);
          setEventModalOpen(false);
        }}
        title="Schedule Interview or Follow-up"
        description="Creates a local event and optional one-time reminder."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setModalError(null);
                setEventModalOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={busy}
              onClick={() => {
                void handleAddEvent();
              }}
            >
              Save Event
            </Button>
          </>
        }
      >
        <div className="space-y-2.5 text-xs">
          {modalError && (
            <div role="alert">
              <StatusIndicator tone="danger" label={modalError} />
            </div>
          )}
          <Select
            label="Event Type"
            value={evKind}
            onChange={(e) => {
              setEvKind(e.target.value as ApplicationEventKind);
            }}
            options={[
              { value: 'interview', label: 'Interview / Assessment' },
              { value: 'follow_up', label: 'Follow-up' },
            ]}
          />
          <Input
            label="Event Title"
            value={evTitle}
            onChange={(e) => {
              setEvTitle(e.target.value);
            }}
            placeholder="e.g., Technical Round 1"
          />
          <Input
            label="Date & Time"
            type="datetime-local"
            value={evDateTime}
            onChange={(e) => {
              setEvDateTime(e.target.value);
            }}
          />
          <Input
            label="Meeting URL (optional)"
            value={evMeetingUrl}
            onChange={(e) => {
              setEvMeetingUrl(e.target.value);
            }}
            placeholder="https://meet.google.com/..."
          />
          <Input
            label="Location / Round Info (optional)"
            value={evLocation}
            onChange={(e) => {
              setEvLocation(e.target.value);
            }}
          />
          <Input
            label="Preparation Notes (optional)"
            value={evNotes}
            onChange={(e) => {
              setEvNotes(e.target.value);
            }}
          />
          <Checkbox
            label="Create one-time local scheduler reminder"
            checked={evCreateReminder}
            onChange={(e) => {
              setEvCreateReminder(e.target.checked);
            }}
          />
        </div>
      </Dialog>

      {/* Delete Application Confirmation */}
      <Dialog
        open={deleteTarget !== null}
        onClose={() => {
          setDeleteTarget(null);
        }}
        title="Delete Application Record?"
        description="Removes this application and any linked one-time reminders."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setDeleteTarget(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                if (!deleteTarget) return;
                const id = deleteTarget.id;
                setDeleteTarget(null);
                void deleteApplicationClient(id).then(async () => {
                  setSelectedAppId(null);
                  setDraftEdits(null);
                  setFeedback({ kind: 'success', message: 'Deleted application record.' });
                  await onChanged();
                });
              }}
            >
              Delete
            </Button>
          </>
        }
      >
        <p className="text-xs">
          The underlying Job Radar opportunity is preserved, while this application record and its
          one-time reminders are removed.
        </p>
      </Dialog>

      {/* Unsaved Edits Switch Guard */}
      <Dialog
        open={pendingSwitchAppId !== null}
        onClose={() => {
          setPendingSwitchAppId(null);
        }}
        title="Discard Unsaved Application Edits?"
        description="You have unsaved changes in the current application."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setPendingSwitchAppId(null);
              }}
            >
              Keep Editing
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                const nextId = pendingSwitchAppId;
                setPendingSwitchAppId(null);
                setDraftEdits(null);
                if (nextId) {
                  setSelectedAppId(nextId);
                }
              }}
            >
              Discard &amp; Switch
            </Button>
          </>
        }
      >
        <p className="text-xs">
          Switching now will discard your unsaved edits. Save your changes first if you want to keep
          them.
        </p>
      </Dialog>
    </div>
  );
}

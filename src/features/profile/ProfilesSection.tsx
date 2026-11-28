import { useMemo, useState } from 'react';
import {
  Copy,
  ExternalLink,
  FileText,
  History,
  Layers,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { formatLocalDateTime } from '@/src/features/scheduler/recurrence';
import { getUpcomingReminders } from '@/src/features/scheduler/useSchedulerState';
import {
  addVisibilityObservationClient,
  createProfileDraftClient,
  createProfileSnapshotClient,
  deleteProfileDraftClient,
  duplicateProfileDraftClient,
  restoreSnapshotClient,
  selectActiveProfileDraftClient,
  startMaintenanceSessionClient,
  updateMaintenanceSessionClient,
  updateProfileDraftClient,
} from '@/src/shared/messaging/profileClient';
import type {
  MaintenanceSessionStatus,
  ProfileCollection,
  ProfileDraft,
  ProfileSnapshot,
  ScheduledTask,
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
  StatusIndicator,
} from '@/src/shared/ui';
import {
  NAUKRI_PROFILE_URL,
  compareProfileDraftWithSnapshot,
  isAllowedNaukriUrl,
  type FieldDiffKind,
} from './diff';

type ProfileTab = 'editor' | 'snapshots' | 'history' | 'visibility';

export interface ProfilesSectionProps {
  loading: boolean;
  profile: ProfileCollection;
  tasks: ScheduledTask[];
  onChanged: () => Promise<void>;
  onOpenScheduler: () => void;
}

interface DraftFormState {
  id: string | null;
  name: string;
  headline: string;
  summary: string;
  skillsText: string;
  projectsText: string;
  rolesText: string;
  locationsText: string;
  experienceYears: string;
  resumeReference: string;
}

function draftToForm(draft: ProfileDraft): DraftFormState {
  return {
    id: draft.id,
    name: draft.name,
    headline: draft.headline,
    summary: draft.summary,
    skillsText: draft.skills.join(', '),
    projectsText: draft.projectHighlights.join('\n'),
    rolesText: draft.targetRoles.join(', '),
    locationsText: draft.preferredLocations.join(', '),
    experienceYears: String(draft.experienceYears),
    resumeReference: draft.resumeReference ?? '',
  };
}

function emptyDraftForm(): DraftFormState {
  return {
    id: null,
    name: 'Primary Developer Profile',
    headline: '',
    summary: '',
    skillsText: '',
    projectsText: '',
    rolesText: '',
    locationsText: '',
    experienceYears: '0',
    resumeReference: '',
  };
}

function formsEqual(a: DraftFormState, b: DraftFormState): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.headline === b.headline &&
    a.summary === b.summary &&
    a.skillsText === b.skillsText &&
    a.projectsText === b.projectsText &&
    a.rolesText === b.rolesText &&
    a.locationsText === b.locationsText &&
    a.experienceYears === b.experienceYears &&
    a.resumeReference === b.resumeReference
  );
}

function splitCommaList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitLineList(raw: string): string[] {
  return raw
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

const SESSION_STATUS_LABELS: Record<MaintenanceSessionStatus, string> = {
  ready_for_review: 'Ready for review',
  review_pending: 'Review pending',
  changes_prepared: 'Changes prepared',
  confirmed_complete: 'Confirmed complete',
  no_changes_required: 'No changes required',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

const DIFF_BADGE_LABELS: Record<FieldDiffKind, string> = {
  added: 'Added',
  modified: 'Modified',
  removed: 'Removed',
  unchanged: 'Unchanged',
};

export function ProfilesSection({
  loading,
  profile,
  tasks,
  onChanged,
  onOpenScheduler,
}: ProfilesSectionProps) {
  const [tab, setTab] = useState<ProfileTab>('editor');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  const activeDraft = useMemo(
    () => profile.drafts.find((d) => d.id === profile.activeDraftId) ?? profile.drafts[0] ?? null,
    [profile.drafts, profile.activeDraftId],
  );

  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [draftEdits, setDraftEdits] = useState<DraftFormState | null>(null);
  const [pendingSwitch, setPendingSwitch] = useState<
    { kind: 'select'; draft: ProfileDraft } | { kind: 'new' } | null
  >(null);

  const baselineForm = useMemo(
    () =>
      isCreatingNew ? emptyDraftForm() : activeDraft ? draftToForm(activeDraft) : emptyDraftForm(),
    [isCreatingNew, activeDraft],
  );
  const form = draftEdits ?? baselineForm;
  const setForm = (updater: DraftFormState | ((prev: DraftFormState) => DraftFormState)) => {
    setDraftEdits((prev) => {
      const current = prev ?? baselineForm;
      return typeof updater === 'function' ? updater(current) : updater;
    });
  };
  const isDirty = useMemo(
    () => draftEdits !== null && !formsEqual(draftEdits, baselineForm),
    [draftEdits, baselineForm],
  );

  const [deleteDraftTarget, setDeleteDraftTarget] = useState<ProfileDraft | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<ProfileSnapshot | null>(null);
  const [compareSnapshotId, setCompareSnapshotId] = useState<string | null>(null);
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [confirmedFields, setConfirmedFields] = useState<string[]>([
    'headline',
    'summary',
    'skills',
  ]);
  const [confirmNote, setConfirmNote] = useState('');

  const [obsDate, setObsDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [obsPeriod, setObsPeriod] = useState('Last 7 days');
  const [obsAppearances, setObsAppearances] = useState('');
  const [obsViews, setObsViews] = useState('');
  const [obsContacts, setObsContacts] = useState('');
  const [obsNote, setObsNote] = useState('');

  const nextProfileReview = useMemo(() => {
    const profileTasks = tasks.filter((t) => t.kind === 'profile_review');
    return getUpcomingReminders(profileTasks)[0] ?? null;
  }, [tasks]);

  const activeSession = useMemo(
    () =>
      [...profile.sessions]
        .reverse()
        .find(
          (s) =>
            s.status === 'ready_for_review' ||
            s.status === 'review_pending' ||
            s.status === 'changes_prepared',
        ) ?? null,
    [profile.sessions],
  );

  const latestConfirmedSnapshot = useMemo(
    () =>
      [...profile.snapshots].reverse().find((s) => s.source === 'naukri_confirmed') ??
      profile.snapshots.at(-1) ??
      null,
    [profile.snapshots],
  );

  const compareTarget = useMemo(
    () => profile.snapshots.find((s) => s.id === compareSnapshotId) ?? latestConfirmedSnapshot,
    [profile.snapshots, compareSnapshotId, latestConfirmedSnapshot],
  );

  const activeDiffs = useMemo(
    () => (activeDraft ? compareProfileDraftWithSnapshot(activeDraft, compareTarget) : []),
    [activeDraft, compareTarget],
  );

  const handleCopy = async (label: string, text: string) => {
    if (!text.trim()) {
      setFeedback({ kind: 'error', message: `${label} is empty.` });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ kind: 'success', message: `Copied ${label} to clipboard.` });
    } catch {
      setFeedback({
        kind: 'error',
        message: `Clipboard access unavailable. Copy ${label} manually.`,
      });
    }
  };

  const handleOpenNaukri = async () => {
    if (!isAllowedNaukriUrl(NAUKRI_PROFILE_URL)) {
      setFeedback({ kind: 'error', message: 'Blocked untrusted Naukri navigation URL.' });
      return;
    }
    try {
      await browser.tabs.create({ url: NAUKRI_PROFILE_URL });
      if (activeSession && activeSession.status !== 'changes_prepared') {
        await updateMaintenanceSessionClient(
          activeSession.id,
          'changes_prepared',
          [],
          'Opened Naukri profile page for user review.',
        );
        await onChanged();
      }
      setFeedback({
        kind: 'success',
        message: 'Opened Naukri profile page. Confirm your changes below once saved on Naukri.',
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to open Naukri tab.',
      });
    }
  };

  const handleSaveDraft = async () => {
    const trimmedName = form.name.trim();
    const trimmedHeadline = form.headline.trim();
    const trimmedSummary = form.summary.trim();
    const trimmedResumeRef = form.resumeReference.trim();
    const skills = splitCommaList(form.skillsText);
    const projectHighlights = splitLineList(form.projectsText);
    const targetRoles = splitCommaList(form.rolesText);
    const preferredLocations = splitCommaList(form.locationsText);
    const exp = Number(form.experienceYears);

    if (!trimmedName || !trimmedHeadline || !trimmedSummary) {
      setFeedback({
        kind: 'error',
        message: 'Draft name, resume headline, and profile summary are required.',
      });
      return;
    }
    if (trimmedName.length > 80) {
      setFeedback({ kind: 'error', message: 'Draft name must be 80 characters or fewer.' });
      return;
    }
    if (trimmedHeadline.length > 250) {
      setFeedback({
        kind: 'error',
        message: 'Resume headline must be 250 characters or fewer.',
      });
      return;
    }
    if (trimmedSummary.length > 4000) {
      setFeedback({
        kind: 'error',
        message: 'Profile summary must be 4000 characters or fewer.',
      });
      return;
    }
    if (skills.length > 50) {
      setFeedback({ kind: 'error', message: 'Key skills cannot exceed 50 items.' });
      return;
    }
    if (projectHighlights.length > 15) {
      setFeedback({ kind: 'error', message: 'Project highlights cannot exceed 15 lines.' });
      return;
    }
    if (targetRoles.length > 20 || preferredLocations.length > 20) {
      setFeedback({
        kind: 'error',
        message: 'Target roles and preferred locations cannot exceed 20 items each.',
      });
      return;
    }
    if (trimmedResumeRef.length > 200) {
      setFeedback({
        kind: 'error',
        message: 'Resume reference must be 200 characters or fewer.',
      });
      return;
    }
    if (Number.isNaN(exp) || exp < 0 || exp > 60) {
      setFeedback({ kind: 'error', message: 'Experience years must be between 0 and 60.' });
      return;
    }

    const payload = {
      name: trimmedName,
      headline: trimmedHeadline,
      summary: trimmedSummary,
      skills,
      projectHighlights,
      targetRoles,
      preferredLocations,
      experienceYears: exp,
      ...(trimmedResumeRef ? { resumeReference: trimmedResumeRef } : {}),
    };

    setBusy(true);
    setFeedback(null);
    const res =
      !isCreatingNew && form.id
        ? await updateProfileDraftClient({ id: form.id, ...payload })
        : await createProfileDraftClient(payload);
    setBusy(false);

    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.error });
      return;
    }
    setDraftEdits(null);
    setIsCreatingNew(false);
    setFeedback({
      kind: 'success',
      message: 'Saved local profile draft (Naukri remote profile is unchanged).',
    });
    await onChanged();
  };

  const handleSaveLocalSnapshot = async () => {
    if (!activeDraft) return;
    setBusy(true);
    const res = await createProfileSnapshotClient(activeDraft.id, 'manual', 'Saved local snapshot');
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.error });
      return;
    }
    setFeedback({ kind: 'success', message: 'Saved local profile snapshot.' });
    await onChanged();
  };

  const handleStartSession = async () => {
    setBusy(true);
    const res = await startMaintenanceSessionClient(activeDraft?.id);
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.error });
      return;
    }
    setFeedback({
      kind: 'success',
      message: 'Started local maintenance review session.',
    });
    await onChanged();
  };

  const handleSessionOutcome = async (
    status: MaintenanceSessionStatus,
    fields: string[] = [],
    note?: string,
  ) => {
    if (!activeSession) return;
    setBusy(true);
    const res = await updateMaintenanceSessionClient(activeSession.id, status, fields, note);
    setBusy(false);
    setConfirmModalOpen(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.error });
      return;
    }
    setFeedback({
      kind: 'success',
      message:
        status === 'confirmed_complete'
          ? 'Recorded user-confirmed Naukri profile update and saved snapshot.'
          : `Maintenance session marked: ${SESSION_STATUS_LABELS[status]}.`,
    });
    await onChanged();
  };

  const handleAddObservation = async () => {
    if (!obsDate.trim() || !obsPeriod.trim()) {
      setFeedback({ kind: 'error', message: 'Observation date and period are required.' });
      return;
    }
    const appearances = obsAppearances.trim() ? Number(obsAppearances) : undefined;
    const views = obsViews.trim() ? Number(obsViews) : undefined;
    const contacts = obsContacts.trim() ? Number(obsContacts) : undefined;

    setBusy(true);
    const res = await addVisibilityObservationClient({
      observedDate: obsDate.trim(),
      periodLabel: obsPeriod.trim(),
      ...(appearances !== undefined && !Number.isNaN(appearances)
        ? { searchAppearances: appearances }
        : {}),
      ...(views !== undefined && !Number.isNaN(views) ? { profileViews: views } : {}),
      ...(contacts !== undefined && !Number.isNaN(contacts) ? { recruiterContacts: contacts } : {}),
      ...(obsNote.trim() ? { note: obsNote.trim() } : {}),
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.error });
      return;
    }
    setObsAppearances('');
    setObsViews('');
    setObsContacts('');
    setObsNote('');
    setFeedback({ kind: 'success', message: 'Saved manual visibility observation.' });
    await onChanged();
  };

  if (loading) {
    return <LoadingState label="Loading profile workspace…" />;
  }

  return (
    <div className="space-y-6">
      {/* Workspace Status Summary */}
      <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-[13px] font-semibold text-[var(--text-primary)]">
              Naukri.com · User-Assisted Local Workspace
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Last confirmed Naukri update:{' '}
              {profile.lastConfirmedRemoteUpdateAt
                ? formatLocalDateTime(new Date(profile.lastConfirmedRemoteUpdateAt))
                : 'Not yet confirmed'}
              {' · '}
              Next review:{' '}
              {nextProfileReview
                ? formatLocalDateTime(nextProfileReview.nextOccurrence)
                : 'No schedule'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={onOpenScheduler}>
              {nextProfileReview ? 'Manage Schedule' : 'Schedule Review'}
            </Button>
            <Button
              size="sm"
              variant="primary"
              rightIcon={<ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => {
                void handleOpenNaukri();
              }}
            >
              Open Naukri Profile
            </Button>
          </div>
        </div>

        {/* Active Maintenance Session Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-subtle)]/50 px-4 py-3">
          {activeSession ? (
            <>
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <StatusIndicator
                    tone="info"
                    label={`Maintenance Session: ${SESSION_STATUS_LABELS[activeSession.status]}`}
                  />
                  {activeSession.draftName && (
                    <span className="text-xs text-[var(--text-secondary)]">
                      ({activeSession.draftName})
                    </span>
                  )}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Copy your prepared fields, save changes on Naukri, then confirm what you updated.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="primary"
                  disabled={busy || (!activeSession.preparedDraft && !activeSession.draftId)}
                  onClick={() => {
                    setConfirmModalOpen(true);
                  }}
                >
                  Confirm Updated on Naukri
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    void handleSessionOutcome('no_changes_required');
                  }}
                >
                  No Changes Needed
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    void handleSessionOutcome('cancelled');
                  }}
                >
                  Cancel
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-xs text-[var(--text-secondary)]">
                Start a maintenance review to compare your draft against the last confirmed snapshot
                and log updates.
              </p>
              <Button
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => {
                  void handleStartSession();
                }}
              >
                Start Maintenance Review
              </Button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5"
          aria-live="polite"
          data-testid="profile-feedback"
        >
          <StatusIndicator
            tone={feedback.kind === 'success' ? 'success' : 'danger'}
            label={feedback.message}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl<ProfileTab>
          label="Profile workspace views"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'editor', label: 'Drafts & Editor' },
            { value: 'snapshots', label: 'Snapshots & Diff' },
            { value: 'history', label: 'Maintenance History' },
            { value: 'visibility', label: 'Visibility Log' },
          ]}
        />
      </div>

      {tab === 'editor' && (
        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          {/* Drafts Sidebar */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                Drafts ({profile.drafts.length}/20)
              </h3>
              <Button
                size="sm"
                variant="ghost"
                leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={() => {
                  if (isDirty) {
                    setPendingSwitch({ kind: 'new' });
                    return;
                  }
                  setIsCreatingNew(true);
                  setDraftEdits(null);
                }}
              >
                New
              </Button>
            </div>

            {profile.drafts.length === 0 ? (
              <EmptyState
                icon={<FileText className="h-4 w-4" aria-hidden="true" />}
                title="No drafts yet"
                description="Create your first truthful Naukri profile draft on the right."
              />
            ) : (
              <ul
                className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
                data-testid="profile-draft-list"
              >
                {profile.drafts.map((d) => {
                  const isActive = d.id === activeDraft?.id && !isCreatingNew;
                  return (
                    <li
                      key={d.id}
                      className={`flex items-center justify-between gap-2 px-3 py-2.5 ${
                        isActive ? 'bg-[var(--bg-selected)]' : ''
                      }`}
                    >
                      <button
                        type="button"
                        className="min-w-0 flex-1 text-left"
                        onClick={() => {
                          if (d.id === activeDraft?.id && !isCreatingNew) {
                            return;
                          }
                          if (isDirty) {
                            setPendingSwitch({ kind: 'select', draft: d });
                            return;
                          }
                          setIsCreatingNew(false);
                          setDraftEdits(null);
                          void selectActiveProfileDraftClient(d.id).then(() => onChanged());
                        }}
                      >
                        <p className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                          {d.name}
                        </p>
                        <p className="truncate text-[11px] text-[var(--text-secondary)]">
                          {isActive ? 'Active draft' : 'Select draft'}
                        </p>
                      </button>
                      <div className="flex items-center gap-0.5">
                        <IconButton
                          aria-label={`Duplicate ${d.name}`}
                          size="sm"
                          onClick={() => {
                            setIsCreatingNew(false);
                            void duplicateProfileDraftClient(d.id).then(async (res) => {
                              if (res.ok) {
                                const created = res.data.drafts.find(
                                  (item) => item.id === res.data.activeDraftId,
                                );
                                if (created) {
                                  setForm(draftToForm(created));
                                }
                              }
                              await onChanged();
                            });
                          }}
                        >
                          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                        </IconButton>
                        <IconButton
                          aria-label={`Delete ${d.name}`}
                          size="sm"
                          onClick={() => {
                            setDeleteDraftTarget(d);
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </IconButton>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* Profile Content Editor */}
          <div className="space-y-4 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    {isCreatingNew
                      ? 'New Profile Draft'
                      : (activeDraft?.name ?? 'Create Profile Draft')}
                  </h3>
                  {isDirty ? (
                    <StatusIndicator tone="warning" label="Unsaved local edits" />
                  ) : (
                    activeDraft &&
                    !isCreatingNew && <StatusIndicator tone="neutral" label="Saved locally" />
                  )}
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Local draft changes do not modify your Naukri account automatically.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeDraft && !isCreatingNew && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      void handleSaveLocalSnapshot();
                    }}
                  >
                    Save Snapshot
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="primary"
                  loading={busy}
                  onClick={() => {
                    void handleSaveDraft();
                  }}
                >
                  Save Draft
                </Button>
              </div>
            </div>

            <Input
              label="Draft name"
              value={form.name}
              onChange={(e) => {
                setForm((p) => ({ ...p, name: e.target.value }));
              }}
              placeholder="e.g., Full-stack Developer"
            />

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-primary)]">
                  Resume Headline ({form.headline.length}/250 · ideal 100–120)
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<Copy className="h-3 w-3" aria-hidden="true" />}
                  onClick={() => {
                    void handleCopy('Resume Headline', form.headline);
                  }}
                >
                  Copy Headline
                </Button>
              </div>
              <Input
                label="Resume Headline"
                aria-label="Resume Headline"
                value={form.headline}
                onChange={(e) => {
                  setForm((p) => ({ ...p, headline: e.target.value }));
                }}
                placeholder="Role | Years | Core Skills | Measurable Outcome"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="profile-summary-input"
                  className="text-xs font-medium text-[var(--text-primary)]"
                >
                  Profile Summary ({form.summary.length}/4000)
                </label>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<Copy className="h-3 w-3" aria-hidden="true" />}
                  onClick={() => {
                    void handleCopy('Profile Summary', form.summary);
                  }}
                >
                  Copy Summary
                </Button>
              </div>
              <textarea
                id="profile-summary-input"
                rows={4}
                value={form.summary}
                onChange={(e) => {
                  setForm((p) => ({ ...p, summary: e.target.value }));
                }}
                placeholder="Concise summary of your experience, core competencies, and target roles..."
                className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-primary)]">
                  Key Skills ({splitCommaList(form.skillsText).length}/50 · comma-separated)
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<Copy className="h-3 w-3" aria-hidden="true" />}
                  onClick={() => {
                    void handleCopy('Key Skills', form.skillsText);
                  }}
                >
                  Copy Skills
                </Button>
              </div>
              <Input
                label="Key Skills"
                aria-label="Key Skills"
                value={form.skillsText}
                onChange={(e) => {
                  setForm((p) => ({ ...p, skillsText: e.target.value }));
                }}
                placeholder="TypeScript, React, Node.js, PostgreSQL"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="profile-projects-input"
                  className="text-xs font-medium text-[var(--text-primary)]"
                >
                  Project Highlights ({splitLineList(form.projectsText).length}/15 · one per line)
                </label>
                <Button
                  size="sm"
                  variant="ghost"
                  leftIcon={<Copy className="h-3 w-3" aria-hidden="true" />}
                  onClick={() => {
                    void handleCopy('Project Highlights', form.projectsText);
                  }}
                >
                  Copy Projects
                </Button>
              </div>
              <textarea
                id="profile-projects-input"
                rows={3}
                value={form.projectsText}
                onChange={(e) => {
                  setForm((p) => ({ ...p, projectsText: e.target.value }));
                }}
                placeholder="Built CareerDot local-first Chrome extension..."
                className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-3 py-2 text-[13px] text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Target job roles (comma-separated)"
                value={form.rolesText}
                onChange={(e) => {
                  setForm((p) => ({ ...p, rolesText: e.target.value }));
                }}
                placeholder="Frontend Engineer, Full-stack Developer"
              />
              <Input
                label="Preferred locations (comma-separated)"
                value={form.locationsText}
                onChange={(e) => {
                  setForm((p) => ({ ...p, locationsText: e.target.value }));
                }}
                placeholder="Bengaluru, Remote"
              />
              <Input
                label="Experience (years)"
                type="number"
                value={form.experienceYears}
                onChange={(e) => {
                  setForm((p) => ({ ...p, experienceYears: e.target.value }));
                }}
              />
              <Input
                label="Resume reference (local label)"
                value={form.resumeReference}
                onChange={(e) => {
                  setForm((p) => ({ ...p, resumeReference: e.target.value }));
                }}
                placeholder="e.g., Resume_2026_v3.pdf"
              />
            </div>
          </div>
        </div>
      )}

      {tab === 'snapshots' && (
        <div className="space-y-6">
          {activeDraft && (
            <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
              <h3 className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase">
                Comparison: Active Draft ({activeDraft.name}) vs{' '}
                {compareTarget
                  ? `${compareTarget.source === 'naukri_confirmed' ? 'Confirmed' : 'Local'} Snapshot (${formatLocalDateTime(new Date(compareTarget.createdAt))})`
                  : 'No Previous Snapshot'}
              </h3>
              <ul
                className="mt-3 divide-y divide-[var(--border-subtle)] text-xs"
                data-testid="profile-diff-list"
              >
                {activeDiffs.map((diff) => (
                  <li key={diff.field} className="py-2">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[var(--text-primary)]">{diff.label}</span>
                      <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                        {DIFF_BADGE_LABELS[diff.kind]}
                      </span>
                    </div>
                    {diff.kind !== 'unchanged' && (
                      <div className="mt-1 space-y-0.5 text-[11px] text-[var(--text-secondary)]">
                        {diff.before && <p>Previous: {diff.before}</p>}
                        {diff.after && (
                          <p className="text-[var(--text-primary)]">Draft: {diff.after}</p>
                        )}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {profile.snapshots.length === 0 ? (
            <EmptyState
              icon={<History className="h-4 w-4" aria-hidden="true" />}
              title="No profile snapshots yet"
              description="Save a local snapshot from the editor or confirm a Naukri update to track version history."
            />
          ) : (
            <ul
              className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
              data-testid="profile-snapshot-list"
            >
              {[...profile.snapshots].reverse().map((snap) => (
                <li
                  key={snap.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13px] font-semibold text-[var(--text-primary)]">
                        {snap.draftName ?? 'Profile Snapshot'}
                      </span>
                      <StatusIndicator
                        tone={snap.source === 'naukri_confirmed' ? 'success' : 'neutral'}
                        label={
                          snap.source === 'naukri_confirmed'
                            ? 'Confirmed on Naukri'
                            : 'Local Snapshot'
                        }
                      />
                    </div>
                    <p className="truncate text-[var(--text-secondary)]">
                      {snap.headline ?? 'Partial confirmation (headline unknown)'}
                    </p>
                    <p className="tabular-nums font-mono text-[11px] text-[var(--text-secondary)]">
                      {formatLocalDateTime(new Date(snap.createdAt))}
                      {snap.changedFields && snap.changedFields.length > 0
                        ? ` · Changed: ${snap.changedFields.join(', ')}`
                        : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setCompareSnapshotId(snap.id);
                      }}
                    >
                      Compare
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      leftIcon={<RotateCcw className="h-3 w-3" aria-hidden="true" />}
                      onClick={() => {
                        setRestoreTarget(snap);
                      }}
                    >
                      Restore to Local Draft
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'history' && (
        <div>
          {profile.sessions.length === 0 ? (
            <EmptyState
              icon={<History className="h-4 w-4" aria-hidden="true" />}
              title="No maintenance sessions yet"
              description="Scheduled profile reviews and manual maintenance sessions will appear here."
            />
          ) : (
            <ul
              className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
              data-testid="maintenance-history-list"
            >
              {[...profile.sessions].reverse().map((s) => (
                <li
                  key={s.id}
                  className="flex flex-wrap items-start justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="space-y-0.5">
                    <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                      {s.draftName ?? 'Profile Review'} · {s.triggerSource}
                    </p>
                    {s.confirmedFields.length > 0 && (
                      <p className="text-[var(--text-secondary)]">
                        Confirmed remote fields: {s.confirmedFields.join(', ')}
                      </p>
                    )}
                    {s.note && <p className="text-[var(--text-secondary)]">{s.note}</p>}
                    <p className="tabular-nums font-mono text-[11px] text-[var(--text-secondary)]">
                      {formatLocalDateTime(new Date(s.createdAt))}
                    </p>
                  </div>
                  <StatusIndicator
                    tone={
                      s.status === 'confirmed_complete'
                        ? 'success'
                        : s.status === 'failed'
                          ? 'danger'
                          : s.status === 'cancelled'
                            ? 'neutral'
                            : 'info'
                    }
                    label={SESSION_STATUS_LABELS[s.status]}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'visibility' && (
        <div className="space-y-4">
          <div className="space-y-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Manual Visibility Observations
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Optionally record metrics you observe on Naukri. CareerDot does not scrape or
                fabricate analytics.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label="Observed date"
                type="date"
                value={obsDate}
                onChange={(e) => {
                  setObsDate(e.target.value);
                }}
              />
              <Input
                label="Reporting period"
                value={obsPeriod}
                onChange={(e) => {
                  setObsPeriod(e.target.value);
                }}
                placeholder="Last 7 days"
              />
              <Input
                label="Search appearances"
                type="number"
                value={obsAppearances}
                onChange={(e) => {
                  setObsAppearances(e.target.value);
                }}
              />
              <Input
                label="Profile views"
                type="number"
                value={obsViews}
                onChange={(e) => {
                  setObsViews(e.target.value);
                }}
              />
              <Input
                label="Recruiter contacts"
                type="number"
                value={obsContacts}
                onChange={(e) => {
                  setObsContacts(e.target.value);
                }}
              />
              <Input
                label="Note (optional)"
                value={obsNote}
                onChange={(e) => {
                  setObsNote(e.target.value);
                }}
              />
            </div>
            <div className="flex justify-end">
              <Button
                size="sm"
                variant="primary"
                loading={busy}
                onClick={() => {
                  void handleAddObservation();
                }}
              >
                Record Observation
              </Button>
            </div>
          </div>

          {profile.observations.length > 0 && (
            <ul
              className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
              data-testid="visibility-observations-list"
            >
              {[...profile.observations].reverse().map((obs) => (
                <li
                  key={obs.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div>
                    <p className="font-medium text-[var(--text-primary)]">
                      {obs.observedDate} · {obs.periodLabel}
                    </p>
                    {obs.note && <p className="text-[var(--text-secondary)]">{obs.note}</p>}
                  </div>
                  <div className="flex flex-wrap gap-3 tabular-nums font-mono text-[var(--text-primary)]">
                    {obs.searchAppearances !== undefined && (
                      <span>Appearances: {obs.searchAppearances}</span>
                    )}
                    {obs.profileViews !== undefined && <span>Views: {obs.profileViews}</span>}
                    {obs.recruiterContacts !== undefined && (
                      <span>Contacts: {obs.recruiterContacts}</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Delete Draft Confirmation */}
      <Dialog
        open={deleteDraftTarget !== null}
        onClose={() => {
          setDeleteDraftTarget(null);
        }}
        title="Delete Profile Draft?"
        description={deleteDraftTarget ? `Remove "${deleteDraftTarget.name}"` : undefined}
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setDeleteDraftTarget(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                if (!deleteDraftTarget) return;
                const targetId = deleteDraftTarget.id;
                setDeleteDraftTarget(null);
                void deleteProfileDraftClient(targetId).then(() => {
                  if (targetId === activeDraft?.id) {
                    setDraftEdits(null);
                  }
                  return onChanged();
                });
              }}
            >
              Delete Draft
            </Button>
          </>
        }
      >
        <p className="text-xs">
          Deleting a local draft does not affect your live Naukri profile or saved snapshots.
        </p>
      </Dialog>

      {/* Restore Snapshot Confirmation */}
      <Dialog
        open={restoreTarget !== null}
        onClose={() => {
          setRestoreTarget(null);
        }}
        title="Restore Snapshot as Local Draft?"
        description="Creates a new local draft from this snapshot."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setRestoreTarget(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                if (!restoreTarget) return;
                const snapId = restoreTarget.id;
                setRestoreTarget(null);
                void restoreSnapshotClient(snapId).then(async (res) => {
                  if (!res.ok) {
                    setFeedback({ kind: 'error', message: res.error });
                    return;
                  }
                  setTab('editor');
                  setIsCreatingNew(false);
                  setDraftEdits(null);
                  setFeedback({
                    kind: 'success',
                    message:
                      'Restored snapshot to a new local draft. Your remote Naukri profile was not modified.',
                  });
                  await onChanged();
                });
              }}
            >
              Restore Locally
            </Button>
          </>
        }
      >
        <p className="text-xs">
          Restoring creates a local draft in CareerDot only. It does <strong>not</strong> modify
          your remote Naukri profile.
        </p>
      </Dialog>

      {/* Confirm Remote Update Dialog */}
      <Dialog
        open={confirmModalOpen}
        onClose={() => {
          setConfirmModalOpen(false);
        }}
        title="Confirm Naukri Profile Update"
        description="Select only the fields you actually saved on Naukri.com"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setConfirmModalOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={busy || confirmedFields.length === 0}
              onClick={() => {
                void handleSessionOutcome('confirmed_complete', confirmedFields, confirmNote);
              }}
            >
              Confirm Update
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid gap-1.5 sm:grid-cols-2">
            {[
              { id: 'headline', label: 'Resume Headline' },
              { id: 'summary', label: 'Profile Summary' },
              { id: 'skills', label: 'Key Skills' },
              { id: 'projectHighlights', label: 'Project Highlights' },
              { id: 'targetRoles', label: 'Target Roles' },
              { id: 'preferredLocations', label: 'Preferred Locations' },
              { id: 'experienceYears', label: 'Experience (Years)' },
              { id: 'resumeReference', label: 'Resume File' },
            ].map((item) => (
              <Checkbox
                key={item.id}
                label={item.label}
                checked={confirmedFields.includes(item.id)}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setConfirmedFields((prev) =>
                    checked ? [...prev, item.id] : prev.filter((f) => f !== item.id),
                  );
                }}
              />
            ))}
          </div>
          {confirmedFields.length === 0 && (
            <p className="text-[11px] text-[var(--status-danger-fg)]">
              Select at least one field you updated on Naukri, or use “No Changes Needed”.
            </p>
          )}
          <Input
            label="Confirmation note (optional)"
            value={confirmNote}
            onChange={(e) => {
              setConfirmNote(e.target.value);
            }}
            placeholder="e.g., Updated headline and added React 19 skill"
          />
        </div>
      </Dialog>

      {/* Unsaved Draft Switch Confirmation */}
      <Dialog
        open={pendingSwitch !== null}
        onClose={() => {
          setPendingSwitch(null);
        }}
        title="Discard Unsaved Draft Changes?"
        description="You have unsaved local edits in the current draft editor."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setPendingSwitch(null);
              }}
            >
              Keep Editing
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={() => {
                const target = pendingSwitch;
                setPendingSwitch(null);
                if (!target) return;
                if (target.kind === 'new') {
                  setIsCreatingNew(true);
                  setDraftEdits(null);
                } else {
                  setIsCreatingNew(false);
                  setDraftEdits(null);
                  void selectActiveProfileDraftClient(target.draft.id).then(() => onChanged());
                }
              }}
            >
              Discard &amp; Switch
            </Button>
          </>
        }
      >
        <p className="text-xs">
          Switching now will discard your unsaved edits. Save the local draft first if you want to
          keep them.
        </p>
      </Dialog>
    </div>
  );
}

import { useMemo, useState } from 'react';
import {
  Archive,
  Bookmark,
  ExternalLink,
  Layers,
  Plus,
  Radar,
  Search,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { formatLocalDateTime } from '@/src/features/scheduler/recurrence';
import {
  createJobOpportunityClient,
  createSavedSearchClient,
  deleteJobOpportunityClient,
  deleteSavedSearchClient,
  duplicateSavedSearchClient,
  importJobOpportunitiesClient,
  updateJobOpportunityClient,
  updateRadarPreferencesClient,
  updateSavedSearchClient,
  updateSearchReviewClient,
} from '@/src/shared/messaging/radarClient';
import {
  SafeHttpUrlSchema,
  type ApplicationRecord,
  type EmploymentType,
  type FresherEligibility,
  type JobAvailabilityStatus,
  type JobLifecycleStatus,
  type JobOpportunity,
  type JobOpportunityInput,
  type JobSource,
  type ProfileCollection,
  type RadarCollection,
  type RemotePreference,
  type SavedSearch,
  type WorkArrangement,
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
import { detectJobDuplicate } from './duplicates';
import type { CandidateProfilePreferences, EligibilityState } from './eligibility';
import { compareJobMatches, evaluateJobMatch } from './matching';
import { canonicalizeJobUrl, normalizeText, parsePastedJobDescription } from './normalization';
import { buildSavedSearchLinks } from './searchUrls';

type RadarTab = 'opportunities' | 'searches';
type AddJobMode = 'manual' | 'paste' | 'import';

export interface RadarSectionProps {
  loading: boolean;
  radar: RadarCollection;
  profile: ProfileCollection;
  applications?: ApplicationRecord[] | undefined;
  onChanged: () => Promise<void>;
  onOpenScheduler: () => void;
  onOpenProfiles: () => void;
  onTrackApplication?: ((job: JobOpportunity) => Promise<void>) | undefined;
  onOpenApplications?: (() => void) | undefined;
}

function splitComma(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const ELIGIBILITY_TONE: Record<EligibilityState, 'success' | 'warning' | 'danger'> = {
  eligible: 'success',
  review_required: 'warning',
  ineligible: 'danger',
};

const ELIGIBILITY_LABEL: Record<EligibilityState, string> = {
  eligible: 'Eligible',
  review_required: 'Review Required',
  ineligible: 'Ineligible',
};

const AVAILABILITY_LABELS: Record<JobAvailabilityStatus, string> = {
  unknown: 'Unknown',
  user_confirmed_active: 'User-confirmed active',
  user_confirmed_closed: 'User-confirmed closed',
  verified_authorized: 'Verified (authorized source)',
};

const LIFECYCLE_LABELS: Record<JobLifecycleStatus, string> = {
  new: 'New',
  shortlisted: 'Shortlisted',
  not_interested: 'Not interested',
  archived: 'Archived',
};

export function deriveCandidatePreferences(
  radar: RadarCollection,
  profile: ProfileCollection,
): { candidate: CandidateProfilePreferences; sourceLabel: string; hasPreferences: boolean } {
  const activeDraft =
    profile.drafts.find((d) => d.id === profile.activeDraftId) ?? profile.drafts[0] ?? null;
  const prefs = radar.preferences;
  const excludedKeywords = radar.savedSearches.flatMap((s) => s.excludedKeywords);

  if (prefs && !prefs.useActiveProfileDraft) {
    return {
      candidate: {
        targetRoles: prefs.targetRoles,
        skills: prefs.skills,
        preferredLocations: prefs.preferredLocations,
        mandatoryLocations: prefs.mandatoryLocations,
        experienceYears: prefs.experienceYears,
        preferredEmploymentTypes: prefs.preferredEmploymentTypes,
        remotePreference: prefs.remotePreference,
        fresherEligible: prefs.fresherEligible,
        excludedKeywords,
      },
      sourceLabel: 'Custom Radar Preferences',
      hasPreferences: prefs.targetRoles.length > 0 || prefs.skills.length > 0,
    };
  }

  if (activeDraft) {
    return {
      candidate: {
        targetRoles: prefs?.targetRoles.length ? prefs.targetRoles : activeDraft.targetRoles,
        skills: prefs?.skills.length ? prefs.skills : activeDraft.skills,
        preferredLocations: prefs?.preferredLocations.length
          ? prefs.preferredLocations
          : activeDraft.preferredLocations,
        mandatoryLocations: prefs?.mandatoryLocations ?? [],
        experienceYears:
          prefs?.experienceYears !== undefined
            ? prefs.experienceYears
            : activeDraft.experienceYears,
        preferredEmploymentTypes: prefs?.preferredEmploymentTypes ?? [],
        remotePreference: prefs?.remotePreference ?? 'any',
        fresherEligible: prefs?.fresherEligible ?? activeDraft.experienceYears < 1,
        excludedKeywords,
      },
      sourceLabel: `Profile Draft: ${activeDraft.name}`,
      hasPreferences:
        activeDraft.targetRoles.length > 0 ||
        activeDraft.skills.length > 0 ||
        (prefs?.skills.length ?? 0) > 0,
    };
  }

  return {
    candidate: {
      targetRoles: prefs?.targetRoles ?? [],
      skills: prefs?.skills ?? [],
      preferredLocations: prefs?.preferredLocations ?? [],
      mandatoryLocations: prefs?.mandatoryLocations ?? [],
      experienceYears: prefs?.experienceYears,
      preferredEmploymentTypes: prefs?.preferredEmploymentTypes ?? [],
      remotePreference: prefs?.remotePreference ?? 'any',
      fresherEligible: prefs?.fresherEligible ?? true,
      excludedKeywords,
    },
    sourceLabel: prefs ? 'Custom Radar Preferences' : 'No Profile or Preferences Set',
    hasPreferences: Boolean(prefs && (prefs.targetRoles.length > 0 || prefs.skills.length > 0)),
  };
}

export function RadarSection({
  loading,
  radar,
  profile,
  applications = [],
  onChanged,
  onOpenScheduler,
  onOpenProfiles,
  onTrackApplication,
  onOpenApplications,
}: RadarSectionProps) {
  const [tab, setTab] = useState<RadarTab>('opportunities');
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; message: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  // Filters & sorting
  const [searchFilter, setSearchFilter] = useState('');
  const [eligibilityFilter, setEligibilityFilter] = useState<'all' | EligibilityState>('all');
  const [minScoreFilter, setMinScoreFilter] = useState<'0' | '50' | '70'>('0');
  const [employmentFilter, setEmploymentFilter] = useState<'all' | EmploymentType>('all');
  const [locationFilter, setLocationFilter] = useState('');
  const [lifecycleFilter, setLifecycleFilter] = useState<'active' | 'shortlisted' | 'all'>(
    'active',
  );
  const [sortBy, setSortBy] = useState<'recommended' | 'newest'>('recommended');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  // Add Job modal
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addMode, setAddMode] = useState<AddJobMode>('manual');
  const [pasteText, setPasteText] = useState('');
  const [importJsonText, setImportJsonText] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [jobCompany, setJobCompany] = useState('');
  const [jobUrl, setJobUrl] = useState('');
  const [jobLocation, setJobLocation] = useState('');
  const [jobArrangement, setJobArrangement] = useState<WorkArrangement>('unknown');
  const [jobEmployment, setJobEmployment] = useState<EmploymentType>('unknown');
  const [jobReqSkills, setJobReqSkills] = useState('');
  const [jobPrefSkills, setJobPrefSkills] = useState('');
  const [jobMandQuals, setJobMandQuals] = useState('');
  const [jobMinExp, setJobMinExp] = useState('');
  const [jobMaxExp, setJobMaxExp] = useState('');
  const [jobFresherElig, setJobFresherElig] = useState<FresherEligibility>('unknown');
  const [jobSalary, setJobSalary] = useState('');
  const [jobNotes, setJobNotes] = useState('');
  const [dupWarning, setDupWarning] = useState<string | null>(null);
  const [extractionWarnings, setExtractionWarnings] = useState<string[]>([]);

  // Saved Search modal
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [editingSearchId, setEditingSearchId] = useState<string | null>(null);
  const [ssName, setSsName] = useState('');
  const [ssQuery, setSsQuery] = useState('');
  const [ssRoles, setSsRoles] = useState('');
  const [ssLocations, setSsLocations] = useState('');
  const [ssReqSkills, setSsReqSkills] = useState('');
  const [ssPrefSkills, setSsPrefSkills] = useState('');
  const [ssExcluded, setSsExcluded] = useState('');
  const [ssMinExp, setSsMinExp] = useState('');
  const [ssMaxExp, setSsMaxExp] = useState('');
  const [ssRemote, setSsRemote] = useState<RemotePreference>('any');
  const [ssFresherOnly, setSsFresherOnly] = useState(false);
  const [ssPlatforms, setSsPlatforms] = useState<JobSource[]>(['naukri', 'linkedin', 'wellfound']);

  // Preferences modal
  const [prefsModalOpen, setPrefsModalOpen] = useState(false);
  const [prefUseDraft, setPrefUseDraft] = useState(
    radar.preferences?.useActiveProfileDraft ?? true,
  );
  const [prefRoles, setPrefRoles] = useState(radar.preferences?.targetRoles.join(', ') ?? '');
  const [prefSkills, setPrefSkills] = useState(radar.preferences?.skills.join(', ') ?? '');
  const [prefLocations, setPrefLocations] = useState(
    radar.preferences?.preferredLocations.join(', ') ?? '',
  );
  const [prefMandatoryLocs, setPrefMandatoryLocs] = useState(
    radar.preferences?.mandatoryLocations.join(', ') ?? '',
  );
  const [prefExp, setPrefExp] = useState(
    radar.preferences?.experienceYears !== undefined
      ? String(radar.preferences.experienceYears)
      : '',
  );
  const [prefRemote, setPrefRemote] = useState<RemotePreference>(
    radar.preferences?.remotePreference ?? 'any',
  );
  const [prefFresher, setPrefFresher] = useState(radar.preferences?.fresherEligible ?? true);

  const { candidate, sourceLabel, hasPreferences } = useMemo(
    () => deriveCandidatePreferences(radar, profile),
    [radar, profile],
  );

  const pendingReview = useMemo(
    () => [...radar.searchReviews].reverse().find((r) => r.status === 'pending_review') ?? null,
    [radar.searchReviews],
  );

  const evaluatedJobs = useMemo(() => {
    return radar.jobs.map((job) => ({
      job,
      match: evaluateJobMatch(job, candidate),
    }));
  }, [radar.jobs, candidate]);

  const filteredJobs = useMemo(() => {
    const q = normalizeText(searchFilter);
    const locQ = normalizeText(locationFilter);
    const minScore = Number(minScoreFilter);

    const list = evaluatedJobs.filter(({ job, match }) => {
      if (lifecycleFilter === 'active' && job.lifecycleStatus === 'archived') {
        return false;
      }
      if (lifecycleFilter === 'shortlisted' && job.lifecycleStatus !== 'shortlisted') {
        return false;
      }
      if (eligibilityFilter !== 'all' && match.eligibility.state !== eligibilityFilter) {
        return false;
      }
      if (match.overallScore < minScore) {
        return false;
      }
      if (employmentFilter !== 'all' && job.employmentType !== employmentFilter) {
        return false;
      }
      if (locQ && !normalizeText(job.location ?? '').includes(locQ)) {
        return false;
      }
      if (q) {
        const hay = normalizeText(
          `${job.title} ${job.company} ${job.location ?? ''} ${job.requiredSkills.join(' ')} ${job.preferredSkills.join(' ')}`,
        );
        if (!hay.includes(q)) {
          return false;
        }
      }
      return true;
    });

    list.sort((a, b) => {
      if (sortBy === 'newest') {
        return new Date(b.job.capturedAt).getTime() - new Date(a.job.capturedAt).getTime();
      }
      return compareJobMatches(a.match, b.match);
    });
    return list;
  }, [
    evaluatedJobs,
    searchFilter,
    locationFilter,
    minScoreFilter,
    eligibilityFilter,
    employmentFilter,
    lifecycleFilter,
    sortBy,
  ]);

  const selectedItem = useMemo(
    () =>
      filteredJobs.find((item) => item.job.id === selectedJobId) ??
      evaluatedJobs.find((item) => item.job.id === selectedJobId) ??
      filteredJobs[0] ??
      null,
    [filteredJobs, evaluatedJobs, selectedJobId],
  );

  const resetJobForm = () => {
    setPasteText('');
    setImportJsonText('');
    setJobTitle('');
    setJobCompany('');
    setJobUrl('');
    setJobLocation('');
    setJobArrangement('unknown');
    setJobEmployment('unknown');
    setJobReqSkills('');
    setJobPrefSkills('');
    setJobMandQuals('');
    setJobMinExp('');
    setJobMaxExp('');
    setJobFresherElig('unknown');
    setJobSalary('');
    setJobNotes('');
    setDupWarning(null);
    setExtractionWarnings([]);
  };

  const handleExtractFromPaste = () => {
    if (!pasteText.trim()) {
      setFeedback({ kind: 'error', message: 'Paste a job description first to extract fields.' });
      return;
    }
    const parsed = parsePastedJobDescription(pasteText);
    setJobReqSkills(parsed.skills.join(', '));
    setJobEmployment(parsed.employmentType);
    setJobArrangement(parsed.workArrangement);
    setJobFresherElig(parsed.fresherEligibility);
    setJobMinExp(parsed.minExperienceYears !== undefined ? String(parsed.minExperienceYears) : '');
    setJobMaxExp(parsed.maxExperienceYears !== undefined ? String(parsed.maxExperienceYears) : '');
    setExtractionWarnings(parsed.warnings);
    setFeedback({
      kind: 'success',
      message:
        parsed.warnings.length > 0
          ? 'Extracted recognizable fields with uncertainty warnings. Review carefully before saving.'
          : 'Extracted recognizable skills and hints. Review and fill missing fields (title, company, URL) before saving.',
    });
  };

  const handleSaveJob = async (allowPossibleDuplicate: boolean = false) => {
    if (!jobTitle.trim() || !jobCompany.trim() || !jobUrl.trim()) {
      setFeedback({ kind: 'error', message: 'Job title, company, and valid URL are required.' });
      return;
    }
    const urlCheck = SafeHttpUrlSchema.safeParse(jobUrl.trim());
    if (!urlCheck.success) {
      setFeedback({
        kind: 'error',
        message: 'Enter a valid http: or https: URL without embedded credentials.',
      });
      return;
    }

    const minExp = jobMinExp.trim() ? Number(jobMinExp) : undefined;
    const maxExp = jobMaxExp.trim() ? Number(jobMaxExp) : undefined;
    if (
      (minExp !== undefined && (Number.isNaN(minExp) || minExp < 0 || minExp > 60)) ||
      (maxExp !== undefined && (Number.isNaN(maxExp) || maxExp < 0 || maxExp > 60))
    ) {
      setFeedback({ kind: 'error', message: 'Experience years must be between 0 and 60.' });
      return;
    }
    if (minExp !== undefined && maxExp !== undefined && minExp > maxExp) {
      setFeedback({
        kind: 'error',
        message: 'Minimum experience cannot exceed maximum experience.',
      });
      return;
    }

    let canonUrl = jobUrl.trim();
    let sourcePlatform: JobSource = 'manual';
    let sourceJobId: string | undefined;
    try {
      const canon = canonicalizeJobUrl(jobUrl.trim());
      canonUrl = canon.canonicalUrl;
      sourcePlatform = canon.sourcePlatform;
      sourceJobId = canon.sourceJobId;
    } catch {
      // handled above
    }

    const dup = detectJobDuplicate(
      {
        title: jobTitle.trim(),
        company: jobCompany.trim(),
        location: jobLocation.trim() || undefined,
        source: sourcePlatform,
        sourceJobId,
        canonicalUrl: canonUrl,
        url: jobUrl.trim(),
      },
      radar.jobs,
    );

    if (dup.kind === 'exact_source_id' || dup.kind === 'exact_canonical_url') {
      setDupWarning(dup.reason);
      return;
    }
    if (dup.kind === 'possible_duplicate' && !allowPossibleDuplicate) {
      setDupWarning(`${dup.reason} Click "Save Anyway" to keep both.`);
      return;
    }

    const payload: JobOpportunityInput = {
      title: jobTitle.trim(),
      company: jobCompany.trim(),
      url: jobUrl.trim(),
      source: sourcePlatform,
      ...(sourceJobId ? { sourceJobId } : {}),
      ...(jobLocation.trim() ? { location: jobLocation.trim() } : {}),
      workArrangement: jobArrangement,
      employmentType: jobEmployment,
      ...(pasteText.trim() ? { description: pasteText.trim() } : {}),
      requiredSkills: splitComma(jobReqSkills),
      preferredSkills: splitComma(jobPrefSkills),
      mandatoryQualifications: splitComma(jobMandQuals),
      ...(minExp !== undefined ? { minExperienceYears: minExp } : {}),
      ...(maxExp !== undefined ? { maxExperienceYears: maxExp } : {}),
      fresherEligibility: jobFresherElig,
      ...(jobSalary.trim() ? { salaryInfo: jobSalary.trim() } : {}),
      ...(jobNotes.trim() ? { notes: jobNotes.trim() } : {}),
    };

    setBusy(true);
    const res = await createJobOpportunityClient(payload, allowPossibleDuplicate);
    setBusy(false);

    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.error });
      return;
    }
    setAddModalOpen(false);
    resetJobForm();
    setFeedback({ kind: 'success', message: 'Saved job opportunity locally.' });
    await onChanged();
  };

  const handleImportJsonJobs = async () => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(importJsonText);
    } catch {
      setFeedback({ kind: 'error', message: 'Import payload is not valid JSON.' });
      return;
    }
    if (!Array.isArray(parsed)) {
      setFeedback({ kind: 'error', message: 'Import JSON must be an array of job objects.' });
      return;
    }
    setBusy(true);
    const res = await importJobOpportunitiesClient(parsed as JobOpportunityInput[]);
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.error });
      return;
    }
    setAddModalOpen(false);
    resetJobForm();
    setFeedback({
      kind: 'success',
      message: `Imported ${String(res.data.addedCount)} job(s); skipped ${String(res.data.skippedDuplicates)} duplicate(s).`,
    });
    await onChanged();
  };

  const openSearchModal = (existing?: SavedSearch) => {
    if (existing) {
      setEditingSearchId(existing.id);
      setSsName(existing.name);
      setSsQuery(existing.query);
      setSsRoles(existing.targetRoles.join(', '));
      setSsLocations(
        existing.preferredLocations.length > 0
          ? existing.preferredLocations.join(', ')
          : (existing.location ?? ''),
      );
      setSsReqSkills(existing.requiredSkills.join(', '));
      setSsPrefSkills(existing.preferredSkills.join(', '));
      setSsExcluded(existing.excludedKeywords.join(', '));
      setSsMinExp(
        existing.minExperienceYears !== undefined ? String(existing.minExperienceYears) : '',
      );
      setSsMaxExp(
        existing.maxExperienceYears !== undefined ? String(existing.maxExperienceYears) : '',
      );
      setSsRemote(existing.remotePreference);
      setSsFresherOnly(existing.fresherOnly);
      setSsPlatforms(existing.platforms);
    } else {
      setEditingSearchId(null);
      setSsName('');
      setSsQuery('');
      setSsRoles('');
      setSsLocations('');
      setSsReqSkills('');
      setSsPrefSkills('');
      setSsExcluded('');
      setSsMinExp('');
      setSsMaxExp('');
      setSsRemote('any');
      setSsFresherOnly(false);
      setSsPlatforms(['naukri', 'linkedin', 'wellfound']);
    }
    setSearchModalOpen(true);
  };

  const handleSaveSearch = async () => {
    if (!ssName.trim() || !ssQuery.trim()) {
      setFeedback({ kind: 'error', message: 'Search name and query keywords are required.' });
      return;
    }
    const locs = splitComma(ssLocations);
    const minE = ssMinExp.trim() ? Number(ssMinExp) : undefined;
    const maxE = ssMaxExp.trim() ? Number(ssMaxExp) : undefined;
    if (minE !== undefined && maxE !== undefined && minE > maxE) {
      setFeedback({
        kind: 'error',
        message: 'Minimum experience cannot exceed maximum experience.',
      });
      return;
    }

    const payload = {
      name: ssName.trim(),
      query: ssQuery.trim(),
      targetRoles: splitComma(ssRoles),
      ...(locs[0] ? { location: locs[0] } : {}),
      preferredLocations: locs,
      remotePreference: ssRemote,
      employmentTypes: [],
      requiredSkills: splitComma(ssReqSkills),
      preferredSkills: splitComma(ssPrefSkills),
      excludedKeywords: splitComma(ssExcluded),
      ...(minE !== undefined && !Number.isNaN(minE) ? { minExperienceYears: minE } : {}),
      ...(maxE !== undefined && !Number.isNaN(maxE) ? { maxExperienceYears: maxE } : {}),
      fresherOnly: ssFresherOnly,
      platforms: ssPlatforms,
    };

    setBusy(true);
    const res = editingSearchId
      ? await updateSavedSearchClient({ id: editingSearchId, ...payload })
      : await createSavedSearchClient(payload);
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.error });
      return;
    }
    setSearchModalOpen(false);
    setFeedback({ kind: 'success', message: 'Saved search updated.' });
    await onChanged();
  };

  const handleSavePreferences = async () => {
    const exp = prefExp.trim() ? Number(prefExp) : undefined;
    if (exp !== undefined && (Number.isNaN(exp) || exp < 0 || exp > 60)) {
      setFeedback({ kind: 'error', message: 'Experience years must be between 0 and 60.' });
      return;
    }
    setBusy(true);
    const res = await updateRadarPreferencesClient({
      useActiveProfileDraft: prefUseDraft,
      targetRoles: splitComma(prefRoles),
      skills: splitComma(prefSkills),
      preferredLocations: splitComma(prefLocations),
      mandatoryLocations: splitComma(prefMandatoryLocs),
      ...(exp !== undefined ? { experienceYears: exp } : {}),
      preferredEmploymentTypes: [],
      remotePreference: prefRemote,
      fresherEligible: prefFresher,
    });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.error });
      return;
    }
    setPrefsModalOpen(false);
    setFeedback({ kind: 'success', message: 'Updated Job Radar matching preferences.' });
    await onChanged();
  };

  const handleUpdateJobField = async (
    job: JobOpportunity,
    patch: Partial<{
      lifecycleStatus: JobLifecycleStatus;
      availabilityStatus: JobAvailabilityStatus;
      notes: string;
    }>,
  ) => {
    setBusy(true);
    const res = await updateJobOpportunityClient({ id: job.id, ...patch });
    setBusy(false);
    if (!res.ok) {
      setFeedback({ kind: 'error', message: res.error });
      return;
    }
    await onChanged();
  };

  if (loading) {
    return <LoadingState label="Loading Job Radar…" />;
  }

  return (
    <div className="space-y-5">
      {/* Header Status & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-3">
        <div>
          <p className="text-[13px] font-semibold text-[var(--text-primary)]">
            Job Radar · Local Deterministic Matching
          </p>
          <p className="text-xs text-[var(--text-secondary)]">
            Matching source:{' '}
            <span className="font-medium text-[var(--text-primary)]">{sourceLabel}</span>
            {' · '}Scores reflect configured criteria alignment, not hiring probability.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              setPrefsModalOpen(true);
            }}
          >
            Preferences
          </Button>
          <Button size="sm" variant="secondary" onClick={onOpenScheduler}>
            Schedule Search
          </Button>
          <Button
            size="sm"
            variant="primary"
            leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={() => {
              setAddModalOpen(true);
            }}
          >
            Add Job
          </Button>
        </div>
      </div>

      {!hasPreferences && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-subtle)]/60 px-4 py-3 text-xs">
          <p className="text-[var(--text-secondary)]">
            No active profile draft or custom radar skills configured yet. Set your target roles and
            skills to see deterministic match scores.
          </p>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={onOpenProfiles}>
              Create Profile Draft
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setPrefsModalOpen(true);
              }}
            >
              Configure Preferences
            </Button>
          </div>
        </div>
      )}

      {pendingReview && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs"
          data-testid="pending-search-review"
        >
          <div className="space-y-0.5">
            <StatusIndicator tone="info" label="Scheduled Search Reminder Pending" />
            <p className="text-[var(--text-secondary)]">{pendingReview.note}</p>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="primary"
              disabled={busy}
              onClick={() => {
                void updateSearchReviewClient(pendingReview.id, 'completed').then(() =>
                  onChanged(),
                );
              }}
            >
              Mark Reviewed
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => {
                void updateSearchReviewClient(pendingReview.id, 'dismissed').then(() =>
                  onChanged(),
                );
              }}
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5"
          aria-live="polite"
          data-testid="radar-feedback"
        >
          <StatusIndicator
            tone={feedback.kind === 'success' ? 'success' : 'danger'}
            label={feedback.message}
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <SegmentedControl<RadarTab>
          label="Job Radar views"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'opportunities', label: `Opportunities (${String(radar.jobs.length)})` },
            { value: 'searches', label: `Saved Searches (${String(radar.savedSearches.length)})` },
          ]}
        />
      </div>

      {tab === 'opportunities' && (
        <div className="space-y-4">
          {/* Filter Toolbar */}
          <div className="grid gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 sm:grid-cols-6">
            <Input
              label="Search jobs"
              aria-label="Search jobs"
              value={searchFilter}
              onChange={(e) => {
                setSearchFilter(e.target.value);
              }}
              placeholder="Title, company, skill..."
            />
            <Select
              label="Eligibility"
              value={eligibilityFilter}
              onChange={(e) => {
                setEligibilityFilter(e.target.value as 'all' | EligibilityState);
              }}
              options={[
                { value: 'all', label: 'All eligibility' },
                { value: 'eligible', label: 'Eligible' },
                { value: 'review_required', label: 'Review required' },
                { value: 'ineligible', label: 'Ineligible' },
              ]}
            />
            <Select
              label="Min Score"
              value={minScoreFilter}
              onChange={(e) => {
                setMinScoreFilter(e.target.value as '0' | '50' | '70');
              }}
              options={[
                { value: '0', label: 'Any score' },
                { value: '50', label: '50+ alignment' },
                { value: '70', label: '70+ alignment' },
              ]}
            />
            <Select
              label="Employment"
              value={employmentFilter}
              onChange={(e) => {
                setEmploymentFilter(e.target.value as 'all' | EmploymentType);
              }}
              options={[
                { value: 'all', label: 'All types' },
                { value: 'full_time', label: 'Full-time' },
                { value: 'internship', label: 'Internship' },
                { value: 'contract', label: 'Contract' },
                { value: 'unknown', label: 'Unknown' },
              ]}
            />
            <Input
              label="Location filter"
              value={locationFilter}
              onChange={(e) => {
                setLocationFilter(e.target.value);
              }}
              placeholder="e.g., Hyderabad"
            />
            <Select
              label="View & Sort"
              value={`${lifecycleFilter}:${sortBy}`}
              onChange={(e) => {
                const [lf, sb] = e.target.value.split(':') as [
                  'active' | 'shortlisted' | 'all',
                  'recommended' | 'newest',
                ];
                setLifecycleFilter(lf);
                setSortBy(sb);
              }}
              options={[
                { value: 'active:recommended', label: 'Active · Recommended' },
                { value: 'active:newest', label: 'Active · Newest' },
                { value: 'shortlisted:recommended', label: 'Shortlisted · Recommended' },
                { value: 'all:recommended', label: 'All (incl. archived)' },
              ]}
            />
          </div>

          {filteredJobs.length === 0 ? (
            <EmptyState
              icon={<Radar className="h-4 w-4" aria-hidden="true" />}
              title="No matching job opportunities"
              description="Add a job manually, paste a description, or adjust your filters."
              action={
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    resetJobForm();
                    setAddModalOpen(true);
                  }}
                >
                  Add Job Opportunity
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
              {/* Compact Opportunity List */}
              <ul
                className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
                data-testid="radar-job-list"
              >
                {filteredJobs.map(({ job, match }) => {
                  const isSelected = selectedItem?.job.id === job.id;
                  return (
                    <li key={job.id} className={isSelected ? 'bg-[var(--bg-selected)]' : ''}>
                      <button
                        type="button"
                        className="flex w-full items-start justify-between gap-3 px-3.5 py-3 text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--focus-ring)]"
                        onClick={() => {
                          setSelectedJobId(job.id);
                        }}
                      >
                        <div className="min-w-0 space-y-1">
                          <p className="truncate text-[13px] font-semibold text-[var(--text-primary)]">
                            {job.title}
                          </p>
                          <p className="truncate text-xs text-[var(--text-secondary)]">
                            {job.company}
                            {job.location ? ` · ${job.location}` : ' · Location unknown'}
                            {` · ${job.source}`}
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <StatusIndicator
                              tone={ELIGIBILITY_TONE[match.eligibility.state]}
                              label={ELIGIBILITY_LABEL[match.eligibility.state]}
                            />
                            <span className="rounded bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)]">
                              {LIFECYCLE_LABELS[job.lifecycleStatus]}
                            </span>
                          </div>
                        </div>
                        <div className="shrink-0 text-right">
                          <span className="tabular-nums font-mono text-sm font-semibold text-[var(--text-primary)]">
                            {match.overallScore}%
                          </span>
                          <p className="text-[10px] text-[var(--text-secondary)]">
                            {match.recommended ? 'Recommended' : 'Alignment'}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>

              {/* Opportunity Detail View */}
              {selectedItem && (
                <div
                  className="space-y-4 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-xs"
                  data-testid="radar-job-detail"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
                    <div className="min-w-0 space-y-0.5">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {selectedItem.job.title}
                      </h3>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {selectedItem.job.company}
                        {selectedItem.job.location ? ` · ${selectedItem.job.location}` : ''}
                        {` · ${selectedItem.job.workArrangement} · ${selectedItem.job.employmentType}`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="primary"
                        rightIcon={<ExternalLink className="h-3 w-3" aria-hidden="true" />}
                        onClick={() => {
                          void browser.tabs.create({ url: selectedItem.job.url });
                        }}
                      >
                        Open Original
                      </Button>
                      {(() => {
                        const existingApp = applications.find(
                          (a) => a.jobId === selectedItem.job.id,
                        );
                        if (existingApp) {
                          return (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                onOpenApplications?.();
                              }}
                            >
                              Tracked: {existingApp.status}
                            </Button>
                          );
                        }
                        if (onTrackApplication) {
                          return (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                void onTrackApplication(selectedItem.job).catch((err: unknown) => {
                                  setFeedback({
                                    kind: 'error',
                                    message:
                                      err instanceof Error
                                        ? err.message
                                        : 'Unable to track application.',
                                  });
                                });
                              }}
                            >
                              Track Application
                            </Button>
                          );
                        }
                        return null;
                      })()}
                      <Button
                        size="sm"
                        variant={
                          selectedItem.job.lifecycleStatus === 'shortlisted' ? 'secondary' : 'ghost'
                        }
                        leftIcon={<Bookmark className="h-3 w-3" aria-hidden="true" />}
                        onClick={() => {
                          void handleUpdateJobField(selectedItem.job, {
                            lifecycleStatus:
                              selectedItem.job.lifecycleStatus === 'shortlisted'
                                ? 'new'
                                : 'shortlisted',
                          });
                        }}
                      >
                        {selectedItem.job.lifecycleStatus === 'shortlisted'
                          ? 'Shortlisted'
                          : 'Shortlist'}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<Archive className="h-3 w-3" aria-hidden="true" />}
                        onClick={() => {
                          void handleUpdateJobField(selectedItem.job, {
                            lifecycleStatus: 'archived',
                          });
                        }}
                      >
                        Archive
                      </Button>
                      <IconButton
                        aria-label={`Delete ${selectedItem.job.title}`}
                        size="sm"
                        onClick={() => {
                          void deleteJobOpportunityClient(selectedItem.job.id).then(async (res) => {
                            if (!res.ok) {
                              setFeedback({ kind: 'error', message: res.error });
                              return;
                            }
                            setSelectedJobId(null);
                            setFeedback({ kind: 'success', message: 'Deleted job opportunity.' });
                            await onChanged();
                          });
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </IconButton>
                    </div>
                  </div>

                  {/* Eligibility & Score Breakdown */}
                  <div className="space-y-2 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <StatusIndicator
                        tone={ELIGIBILITY_TONE[selectedItem.match.eligibility.state]}
                        label={`Eligibility: ${ELIGIBILITY_LABEL[selectedItem.match.eligibility.state]}`}
                      />
                      <span className="tabular-nums font-mono font-semibold text-[var(--text-primary)]">
                        Match Score: {selectedItem.match.overallScore}/100 · Completeness:{' '}
                        {selectedItem.match.completenessPercent}%
                      </span>
                    </div>
                    <ul className="list-disc space-y-0.5 pl-4 text-[11px] text-[var(--text-secondary)]">
                      {selectedItem.match.eligibility.reasons.map((r, i) => (
                        <li key={i}>{r}</li>
                      ))}
                    </ul>
                    <div className="grid grid-cols-5 gap-1 pt-1 text-center text-[11px]">
                      <div className="rounded bg-[var(--bg-surface)] px-1.5 py-1">
                        <p className="text-[var(--text-secondary)]">Skills</p>
                        <p className="font-mono font-semibold text-[var(--text-primary)]">
                          {selectedItem.match.breakdown.skills}/40
                        </p>
                      </div>
                      <div className="rounded bg-[var(--bg-surface)] px-1.5 py-1">
                        <p className="text-[var(--text-secondary)]">Role</p>
                        <p className="font-mono font-semibold text-[var(--text-primary)]">
                          {selectedItem.match.breakdown.roleRelevance}/25
                        </p>
                      </div>
                      <div className="rounded bg-[var(--bg-surface)] px-1.5 py-1">
                        <p className="text-[var(--text-secondary)]">Exp</p>
                        <p className="font-mono font-semibold text-[var(--text-primary)]">
                          {selectedItem.match.breakdown.experienceAlignment}/15
                        </p>
                      </div>
                      <div className="rounded bg-[var(--bg-surface)] px-1.5 py-1">
                        <p className="text-[var(--text-secondary)]">Loc</p>
                        <p className="font-mono font-semibold text-[var(--text-primary)]">
                          {selectedItem.match.breakdown.locationPreference}/10
                        </p>
                      </div>
                      <div className="rounded bg-[var(--bg-surface)] px-1.5 py-1">
                        <p className="text-[var(--text-secondary)]">Type</p>
                        <p className="font-mono font-semibold text-[var(--text-primary)]">
                          {selectedItem.match.breakdown.employmentType}/10
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Skill Gap Display */}
                  <div className="space-y-1.5">
                    <p className="font-medium text-[var(--text-primary)]">Skill Alignment</p>
                    <p className="text-[var(--text-secondary)]">
                      <span className="font-medium text-[var(--text-primary)]">Matched:</span>{' '}
                      {selectedItem.match.matchedSkills.length > 0
                        ? selectedItem.match.matchedSkills.join(', ')
                        : 'None'}
                    </p>
                    {selectedItem.match.missingRequiredSkills.length > 0 && (
                      <p className="text-[var(--status-danger-fg)]">
                        <span className="font-medium">Missing required:</span>{' '}
                        {selectedItem.match.missingRequiredSkills.join(', ')}
                      </p>
                    )}
                    {selectedItem.match.missingPreferredSkills.length > 0 && (
                      <p className="text-[var(--text-secondary)]">
                        <span className="font-medium">Missing preferred:</span>{' '}
                        {selectedItem.match.missingPreferredSkills.join(', ')}
                      </p>
                    )}
                    {selectedItem.match.unknownWarnings.length > 0 && (
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        Unknown fields: {selectedItem.match.unknownWarnings.join(' ')}
                      </p>
                    )}
                  </div>

                  {/* Availability & Verification */}
                  <div className="grid gap-2 border-t border-[var(--border-subtle)] pt-3 sm:grid-cols-2">
                    <Select
                      label="Availability status"
                      value={selectedItem.job.availabilityStatus}
                      onChange={(e) => {
                        void handleUpdateJobField(selectedItem.job, {
                          availabilityStatus: e.target.value as JobAvailabilityStatus,
                        });
                      }}
                      options={[
                        { value: 'unknown', label: AVAILABILITY_LABELS.unknown },
                        {
                          value: 'user_confirmed_active',
                          label: AVAILABILITY_LABELS.user_confirmed_active,
                        },
                        {
                          value: 'user_confirmed_closed',
                          label: AVAILABILITY_LABELS.user_confirmed_closed,
                        },
                      ]}
                    />
                    <div className="flex flex-col justify-end text-[11px] text-[var(--text-secondary)]">
                      <span>
                        Captured: {formatLocalDateTime(new Date(selectedItem.job.capturedAt))}
                      </span>
                      <span>
                        Last verified:{' '}
                        {selectedItem.job.lastVerifiedAt
                          ? formatLocalDateTime(new Date(selectedItem.job.lastVerifiedAt))
                          : 'Not yet verified'}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'searches' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="primary"
              leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={() => {
                openSearchModal();
              }}
            >
              New Saved Search
            </Button>
          </div>
          {radar.savedSearches.length === 0 ? (
            <EmptyState
              icon={<Search className="h-4 w-4" aria-hidden="true" />}
              title="No saved searches yet"
              description="Create a saved search (e.g., MERN / React Developer in Hyderabad) to open verified search links on Naukri, LinkedIn, Wellfound, or Indeed."
            />
          ) : (
            <ul
              className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]"
              data-testid="saved-search-list"
            >
              {radar.savedSearches.map((s) => {
                const links = buildSavedSearchLinks(s);
                return (
                  <li key={s.id} className="space-y-2 px-4 py-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-[13px] font-semibold text-[var(--text-primary)]">
                          {s.name}
                        </p>
                        <p className="text-[var(--text-secondary)]">
                          Query: {s.query}
                          {s.preferredLocations.length > 0
                            ? ` · Locations: ${s.preferredLocations.join(', ')}`
                            : ''}
                          {s.fresherOnly ? ' · Fresher-only' : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            openSearchModal(s);
                          }}
                        >
                          Edit
                        </Button>
                        <IconButton
                          aria-label={`Duplicate ${s.name}`}
                          size="sm"
                          onClick={() => {
                            void duplicateSavedSearchClient(s.id).then(() => onChanged());
                          }}
                        >
                          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                        </IconButton>
                        <IconButton
                          aria-label={`Delete ${s.name}`}
                          size="sm"
                          onClick={() => {
                            void deleteSavedSearchClient(s.id).then(() => onChanged());
                          }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </IconButton>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {links.map((link) => (
                        <Button
                          key={link.platform}
                          size="sm"
                          variant="secondary"
                          rightIcon={<ExternalLink className="h-3 w-3" aria-hidden="true" />}
                          onClick={() => {
                            void browser.tabs.create({ url: link.url });
                          }}
                        >
                          Open on {link.label}
                        </Button>
                      ))}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* Add Job Dialog */}
      <Dialog
        open={addModalOpen}
        onClose={() => {
          setAddModalOpen(false);
        }}
        title="Add Job Opportunity"
        description="Capture a job manually, extract hints from a pasted description, or import JSON."
        footer={
          addMode === 'import' ? (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  resetJobForm();
                  setAddModalOpen(false);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                loading={busy}
                onClick={() => {
                  void handleImportJsonJobs();
                }}
              >
                Import Jobs
              </Button>
            </>
          ) : (
            <>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  resetJobForm();
                  setAddModalOpen(false);
                }}
              >
                Cancel
              </Button>
              {dupWarning && dupWarning.includes('Possible duplicate') ? (
                <Button
                  variant="primary"
                  size="sm"
                  loading={busy}
                  onClick={() => {
                    void handleSaveJob(true);
                  }}
                >
                  Save Anyway
                </Button>
              ) : (
                <Button
                  variant="primary"
                  size="sm"
                  loading={busy}
                  onClick={() => {
                    void handleSaveJob(false);
                  }}
                >
                  Save Job
                </Button>
              )}
            </>
          )
        }
      >
        <div className="space-y-3 text-xs">
          <SegmentedControl<AddJobMode>
            label="Add job mode"
            value={addMode}
            onChange={setAddMode}
            options={[
              { value: 'manual', label: 'Manual / URL' },
              { value: 'paste', label: 'Paste JD' },
              { value: 'import', label: 'Import JSON' },
            ]}
          />

          {addMode === 'import' ? (
            <div className="space-y-1.5">
              <label htmlFor="radar-import-json" className="font-medium text-[var(--text-primary)]">
                Structured Job JSON Array
              </label>
              <textarea
                id="radar-import-json"
                rows={6}
                value={importJsonText}
                onChange={(e) => {
                  setImportJsonText(e.target.value);
                }}
                placeholder='[{"title":"React Developer","company":"Acme","url":"https://www.naukri.com/job-123456"}]'
                className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-2 font-mono text-xs text-[var(--text-primary)]"
              />
            </div>
          ) : (
            <>
              {addMode === 'paste' && (
                <div className="space-y-1.5">
                  <label
                    htmlFor="radar-paste-jd"
                    className="font-medium text-[var(--text-primary)]"
                  >
                    Paste Job Description (review extracted values below)
                  </label>
                  <textarea
                    id="radar-paste-jd"
                    rows={4}
                    value={pasteText}
                    onChange={(e) => {
                      setPasteText(e.target.value);
                    }}
                    placeholder="Paste job description text here..."
                    className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-canvas)] px-2.5 py-2 text-xs text-[var(--text-primary)]"
                  />
                  <Button size="sm" variant="secondary" onClick={handleExtractFromPaste}>
                    Extract Recognizable Fields
                  </Button>
                  {extractionWarnings.length > 0 && (
                    <div className="space-y-1 pt-1" data-testid="radar-extraction-warnings">
                      {extractionWarnings.map((w, idx) => (
                        <StatusIndicator key={idx} tone="warning" label={w} />
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  label="Job Title"
                  value={jobTitle}
                  onChange={(e) => {
                    setJobTitle(e.target.value);
                  }}
                  placeholder="React / MERN Developer"
                />
                <Input
                  label="Company"
                  value={jobCompany}
                  onChange={(e) => {
                    setJobCompany(e.target.value);
                  }}
                  placeholder="Startup Labs"
                />
              </div>
              <Input
                label="Job URL"
                value={jobUrl}
                onChange={(e) => {
                  setJobUrl(e.target.value);
                }}
                placeholder="https://www.naukri.com/..."
              />
              <div className="grid gap-2 sm:grid-cols-3">
                <Input
                  label="Location"
                  value={jobLocation}
                  onChange={(e) => {
                    setJobLocation(e.target.value);
                  }}
                  placeholder="Hyderabad"
                />
                <Select
                  label="Arrangement"
                  value={jobArrangement}
                  onChange={(e) => {
                    setJobArrangement(e.target.value as WorkArrangement);
                  }}
                  options={[
                    { value: 'unknown', label: 'Unknown' },
                    { value: 'onsite', label: 'Onsite' },
                    { value: 'hybrid', label: 'Hybrid' },
                    { value: 'remote', label: 'Remote' },
                  ]}
                />
                <Select
                  label="Employment"
                  value={jobEmployment}
                  onChange={(e) => {
                    setJobEmployment(e.target.value as EmploymentType);
                  }}
                  options={[
                    { value: 'unknown', label: 'Unknown' },
                    { value: 'full_time', label: 'Full-time' },
                    { value: 'internship', label: 'Internship' },
                    { value: 'contract', label: 'Contract' },
                    { value: 'part_time', label: 'Part-time' },
                  ]}
                />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <Input
                  label="Required Skills (comma-separated)"
                  value={jobReqSkills}
                  onChange={(e) => {
                    setJobReqSkills(e.target.value);
                  }}
                  placeholder="React, Node.js, MongoDB"
                />
                <Input
                  label="Preferred Skills (comma-separated)"
                  value={jobPrefSkills}
                  onChange={(e) => {
                    setJobPrefSkills(e.target.value);
                  }}
                  placeholder="TypeScript, Tailwind CSS"
                />
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <Input
                  label="Min Exp (yrs)"
                  type="number"
                  value={jobMinExp}
                  onChange={(e) => {
                    setJobMinExp(e.target.value);
                  }}
                />
                <Input
                  label="Max Exp (yrs)"
                  type="number"
                  value={jobMaxExp}
                  onChange={(e) => {
                    setJobMaxExp(e.target.value);
                  }}
                />
                <Select
                  label="Fresher Eligibility"
                  value={jobFresherElig}
                  onChange={(e) => {
                    setJobFresherElig(e.target.value as FresherEligibility);
                  }}
                  options={[
                    { value: 'unknown', label: 'Unknown' },
                    { value: 'explicit_fresher', label: 'Explicit Fresher' },
                    { value: 'explicit_internship', label: 'Explicit Internship' },
                    { value: 'experienced_only', label: 'Experienced Only' },
                  ]}
                />
              </div>
              {dupWarning && (
                <div data-testid="radar-duplicate-warning">
                  <StatusIndicator tone="warning" label={dupWarning} />
                </div>
              )}
            </>
          )}
        </div>
      </Dialog>

      {/* Saved Search Modal */}
      <Dialog
        open={searchModalOpen}
        onClose={() => {
          setSearchModalOpen(false);
        }}
        title={editingSearchId ? 'Edit Saved Search' : 'Create Saved Search'}
        description="Configure search queries and verified platform links."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSearchModalOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={busy}
              onClick={() => {
                void handleSaveSearch();
              }}
            >
              Save Search
            </Button>
          </>
        }
      >
        <div className="space-y-2.5 text-xs">
          <Input
            label="Search Name"
            value={ssName}
            onChange={(e) => {
              setSsName(e.target.value);
            }}
            placeholder="Hyderabad MERN Startup Roles"
          />
          <Input
            label="Search Query / Keywords"
            value={ssQuery}
            onChange={(e) => {
              setSsQuery(e.target.value);
            }}
            placeholder="MERN React Full Stack Developer"
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              label="Target Roles (comma-separated)"
              value={ssRoles}
              onChange={(e) => {
                setSsRoles(e.target.value);
              }}
              placeholder="Frontend Developer, Full-stack Developer"
            />
            <Input
              label="Preferred Locations"
              value={ssLocations}
              onChange={(e) => {
                setSsLocations(e.target.value);
              }}
              placeholder="Hyderabad, Remote"
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              label="Required Skills"
              value={ssReqSkills}
              onChange={(e) => {
                setSsReqSkills(e.target.value);
              }}
              placeholder="React, Node.js"
            />
            <Input
              label="Excluded Keywords"
              value={ssExcluded}
              onChange={(e) => {
                setSsExcluded(e.target.value);
              }}
              placeholder="Senior, Lead, 5+ years"
            />
          </div>
          <Checkbox
            label="Fresher-only / entry-level filter"
            checked={ssFresherOnly}
            onChange={(e) => {
              setSsFresherOnly(e.target.checked);
            }}
          />
        </div>
      </Dialog>

      {/* Radar Preferences Modal */}
      <Dialog
        open={prefsModalOpen}
        onClose={() => {
          setPrefsModalOpen(false);
        }}
        title="Job Radar Matching Preferences"
        description="Derive defaults from your active profile draft or specify custom overrides."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setPrefsModalOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={busy}
              onClick={() => {
                void handleSavePreferences();
              }}
            >
              Save Preferences
            </Button>
          </>
        }
      >
        <div className="space-y-2.5 text-xs">
          <Checkbox
            label="Use active profile draft as baseline"
            checked={prefUseDraft}
            onChange={(e) => {
              setPrefUseDraft(e.target.checked);
            }}
          />
          <Input
            label="Target Roles override (comma-separated)"
            value={prefRoles}
            onChange={(e) => {
              setPrefRoles(e.target.value);
            }}
            placeholder="MERN Stack Developer, Frontend Engineer"
          />
          <Input
            label="Skills override (comma-separated)"
            value={prefSkills}
            onChange={(e) => {
              setPrefSkills(e.target.value);
            }}
            placeholder="React, Node.js, MongoDB, Express, TypeScript"
          />
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              label="Preferred Locations"
              value={prefLocations}
              onChange={(e) => {
                setPrefLocations(e.target.value);
              }}
              placeholder="Hyderabad, Bengaluru"
            />
            <Input
              label="Mandatory Locations (hard constraint)"
              value={prefMandatoryLocs}
              onChange={(e) => {
                setPrefMandatoryLocs(e.target.value);
              }}
              placeholder="Hyderabad"
            />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              label="Professional Experience (years)"
              type="number"
              value={prefExp}
              onChange={(e) => {
                setPrefExp(e.target.value);
              }}
              placeholder="0"
            />
            <Select
              label="Remote Preference"
              value={prefRemote}
              onChange={(e) => {
                setPrefRemote(e.target.value as RemotePreference);
              }}
              options={[
                { value: 'any', label: 'Any' },
                { value: 'remote_only', label: 'Remote only' },
                { value: 'hybrid_or_remote', label: 'Hybrid or remote' },
                { value: 'onsite_only', label: 'Onsite only' },
              ]}
            />
          </div>
          <Checkbox
            label="Candidate is fresher / entry-level eligible"
            checked={prefFresher}
            onChange={(e) => {
              setPrefFresher(e.target.checked);
            }}
          />
        </div>
      </Dialog>
    </div>
  );
}

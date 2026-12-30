import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { detectJobDuplicate } from '@/src/features/radar/duplicates';
import {
  evaluateJobEligibility,
  type CandidateProfilePreferences,
} from '@/src/features/radar/eligibility';
import { compareJobMatches, evaluateJobMatch } from '@/src/features/radar/matching';
import {
  canonicalizeJobUrl,
  normalizeSkill,
  parsePastedJobDescription,
  skillsMatch,
} from '@/src/features/radar/normalization';
import { buildPlatformSearchUrl } from '@/src/features/radar/searchUrls';
import { executeTaskOccurrence, handleFiredAlarm } from '@/src/features/scheduler/executor';
import {
  BACKUP_FORMAT_ID,
  CURRENT_SCHEMA_VERSION,
  JobOpportunitySchema,
  StorageController,
  createBrowserStorageAdapter,
  type JobOpportunity,
} from '@/src/shared/storage';

const NOW = new Date(2026, 10, 28, 10, 0, 0, 0);

function makeJob(overrides: Partial<JobOpportunity> = {}): JobOpportunity {
  return JobOpportunitySchema.parse({
    id: overrides.id ?? crypto.randomUUID(),
    title: overrides.title ?? 'React / MERN Stack Developer',
    company: overrides.company ?? 'Hyderabad Startup Labs',
    location: overrides.location ?? 'Hyderabad',
    workArrangement: overrides.workArrangement ?? 'onsite',
    employmentType: overrides.employmentType ?? 'full_time',
    url: overrides.url ?? 'https://www.naukri.com/job-listings-mern-123456',
    canonicalUrl: overrides.canonicalUrl ?? 'https://www.naukri.com/job-listings-mern-123456',
    sourceJobId: overrides.sourceJobId,
    fingerprint:
      overrides.fingerprint ?? 'hyderabad startup labs::react mern stack developer::hyderabad',
    source: overrides.source ?? 'naukri',
    requiredSkills: overrides.requiredSkills ?? ['React', 'Node.js', 'MongoDB'],
    preferredSkills: overrides.preferredSkills ?? ['TypeScript'],
    mandatoryQualifications: overrides.mandatoryQualifications ?? [],
    minExperienceYears: overrides.minExperienceYears,
    maxExperienceYears: overrides.maxExperienceYears,
    fresherEligibility: overrides.fresherEligibility ?? 'explicit_fresher',
    lifecycleStatus: overrides.lifecycleStatus ?? 'new',
    availabilityStatus: overrides.availabilityStatus ?? 'unknown',
    capturedAt: NOW.toISOString(),
    ...overrides,
  });
}

function makeCandidate(
  overrides: Partial<CandidateProfilePreferences> = {},
): CandidateProfilePreferences {
  return {
    targetRoles: ['React Developer', 'MERN Stack Developer', 'Full-stack Developer'],
    skills: ['React.js', 'Node', 'JS', 'TS', 'MongoDB'],
    preferredLocations: ['Hyderabad', 'Remote'],
    mandatoryLocations: [],
    experienceYears: 0,
    preferredEmploymentTypes: ['full_time', 'internship'],
    remotePreference: 'any',
    fresherEligible: true,
    excludedKeywords: [],
    ...overrides,
  };
}

describe('Phase 06 Normalization, Eligibility, Matching & Duplicates', () => {
  it('checks onsite-only preferences before recommending a job', () => {
    const candidate = makeCandidate({ remotePreference: 'onsite_only' });
    for (const workArrangement of ['remote', 'hybrid'] as const) {
      const result = evaluateJobMatch(makeJob({ workArrangement }), candidate);
      expect(result.eligibility.state).toBe('ineligible');
      expect(result.recommended).toBe(false);
    }
    const unknown = evaluateJobMatch(makeJob({ workArrangement: 'unknown' }), candidate);
    expect(unknown.eligibility.state).toBe('review_required');
    expect(unknown.recommended).toBe(false);
    expect(evaluateJobEligibility(makeJob(), candidate).state).toBe('eligible');
  });

  it('normalizes skill aliases and prevents unsafe substring false positives', () => {
    expect(normalizeSkill('  React.js  ')).toBe('react');
    expect(skillsMatch('React.js', 'ReactJS')).toBe(true);
    expect(skillsMatch('Node', 'Node.js')).toBe(true);
    expect(skillsMatch('JS', 'JavaScript')).toBe(true);
    expect(skillsMatch('TS', 'TypeScript')).toBe(true);

    // Substring false-positive guards
    expect(skillsMatch('Java', 'JavaScript')).toBe(false);
    expect(skillsMatch('C', 'C++')).toBe(false);
    expect(skillsMatch('C', 'CSS')).toBe(false);
    expect(skillsMatch('React', 'React Native')).toBe(false);

    // Conservative pasted JD parsing
    const parsed = parsePastedJobDescription(
      'Looking for MERN Stack Intern (0-1 years) with React.js, Node.js, JavaScript. Freshers welcome. Remote.',
    );
    expect(parsed.skills).toContain('React');
    expect(parsed.skills).toContain('Node.js');
    expect(parsed.skills).toContain('JavaScript');
    expect(parsed.skills).not.toContain('Java');
    expect(parsed.skills).not.toContain('React Native');
    expect(parsed.minExperienceYears).toBe(0);
    expect(parsed.maxExperienceYears).toBe(1);
    expect(parsed.employmentType).toBe('internship');
    expect(parsed.workArrangement).toBe('remote');
    expect(parsed.fresherEligibility).toBe('explicit_internship');

    // Unknown info stays unknown
    const minimal = parsePastedJobDescription('Seeking a software engineer.');
    expect(minimal.minExperienceYears).toBeUndefined();
    expect(minimal.employmentType).toBe('unknown');
    expect(minimal.fresherEligibility).toBe('unknown');

    // Invalid structured input rejected
    expect(
      JobOpportunitySchema.safeParse({
        id: 'j1',
        title: 'Dev',
        company: 'Co',
        url: 'javascript:alert(1)',
        fingerprint: 'fp',
        source: 'manual',
        capturedAt: NOW.toISOString(),
      }).success,
    ).toBe(false);
  });

  it('evaluates eligibility separately for fresher, internship, experienced-only, unknown exp, mandatory quals, and hard location', () => {
    const fresherCandidate = makeCandidate({
      experienceYears: 0,
      mandatoryLocations: ['Hyderabad'],
    });

    const fresherJob = makeJob({
      minExperienceYears: 0,
      maxExperienceYears: 1,
      fresherEligibility: 'explicit_fresher',
      location: 'Hyderabad',
    });
    expect(evaluateJobEligibility(fresherJob, fresherCandidate).state).toBe('eligible');

    const seniorJob = makeJob({
      minExperienceYears: 3,
      fresherEligibility: 'experienced_only',
    });
    expect(evaluateJobEligibility(seniorJob, fresherCandidate).state).toBe('ineligible');

    const unknownExpJob = makeJob({
      minExperienceYears: undefined,
      fresherEligibility: 'unknown',
    });
    expect(evaluateJobEligibility(unknownExpJob, fresherCandidate).state).toBe('review_required');

    const mandQualJob = makeJob({
      mandatoryQualifications: ['B.Tech in CS with 70%+'],
    });
    expect(evaluateJobEligibility(mandQualJob, fresherCandidate).state).toBe('review_required');

    const wrongLocJob = makeJob({
      location: 'Pune',
      workArrangement: 'onsite',
    });
    expect(evaluateJobEligibility(wrongLocJob, fresherCandidate).state).toBe('ineligible');
  });

  it('scores matches deterministically, handles empty skills, and prevents ineligible jobs from outranking eligible ones', () => {
    const candidate = makeCandidate();
    const eligibleJob = makeJob({
      id: 'eligible-1',
      title: 'React Developer',
      requiredSkills: ['React', 'TypeScript'],
      preferredSkills: ['Node.js'],
      minExperienceYears: 0,
      maxExperienceYears: 1,
      fresherEligibility: 'explicit_fresher',
    });
    const ineligibleHighSkillJob = makeJob({
      id: 'ineligible-1',
      title: 'React Developer',
      requiredSkills: ['React', 'Node.js', 'MongoDB', 'TypeScript'],
      minExperienceYears: 4,
      fresherEligibility: 'experienced_only',
    });

    const m1 = evaluateJobMatch(eligibleJob, candidate);
    const m1Repeat = evaluateJobMatch(eligibleJob, candidate);
    expect(m1).toEqual(m1Repeat);
    expect(m1.recommended).toBe(true);
    expect(m1.matchedSkills).toEqual(['React', 'TypeScript', 'Node.js']);
    expect(m1.missingRequiredSkills).toEqual([]);

    const m2 = evaluateJobMatch(ineligibleHighSkillJob, candidate);
    expect(m2.recommended).toBe(false);
    expect(m2.eligibility.state).toBe('ineligible');

    // Eligibility overrides ranking
    const sorted = [m2, m1].sort(compareJobMatches);
    expect(sorted[0]).toBe(m1);

    // Empty skill sets
    const emptySkillsMatch = evaluateJobMatch(
      makeJob({ requiredSkills: [], preferredSkills: [] }),
      makeCandidate({ skills: [] }),
    );
    expect(emptySkillsMatch.breakdown.skills).toBe(0);
    expect(emptySkillsMatch.unknownWarnings.length).toBeGreaterThan(0);
  });

  it('canonicalizes URLs, strips tracking params, and distinguishes exact vs possible duplicates', () => {
    const c1 = canonicalizeJobUrl(
      'https://www.linkedin.com/jobs/view/987654321/?utm_source=share&trk=public_jobs',
    );
    expect(c1.sourcePlatform).toBe('linkedin');
    expect(c1.sourceJobId).toBe('987654321');
    expect(c1.canonicalUrl).toBe('https://www.linkedin.com/jobs/view/987654321');

    const cIndeed = canonicalizeJobUrl('https://in.indeed.com/viewjob?jk=abc123def&utm_medium=web');
    expect(cIndeed.sourcePlatform).toBe('indeed');
    expect(cIndeed.sourceJobId).toBe('abc123def');
    expect(cIndeed.canonicalUrl).toContain('jk=abc123def');

    const existing = [
      makeJob({
        id: 'j-existing',
        title: 'Frontend Developer',
        company: 'Acme Tech',
        location: 'Hyderabad',
        source: 'linkedin',
        sourceJobId: '987654321',
        url: 'https://www.linkedin.com/jobs/view/987654321',
        canonicalUrl: 'https://www.linkedin.com/jobs/view/987654321',
        fingerprint: 'acme tech::frontend developer::hyderabad',
      }),
    ];

    expect(
      detectJobDuplicate(
        {
          title: 'Frontend Developer',
          company: 'Acme Tech',
          source: 'linkedin',
          sourceJobId: '987654321',
          url: 'https://www.linkedin.com/jobs/view/987654321?ref=1',
          canonicalUrl: 'https://www.linkedin.com/jobs/view/987654321',
        },
        existing,
      ).kind,
    ).toBe('exact_source_id');

    expect(
      detectJobDuplicate(
        {
          title: 'Frontend Developer',
          company: 'Acme Tech',
          location: 'Hyderabad',
          source: 'naukri',
          url: 'https://www.naukri.com/other-111111',
          canonicalUrl: 'https://www.naukri.com/other-111111',
        },
        existing,
      ).kind,
    ).toBe('possible_duplicate');

    expect(
      detectJobDuplicate(
        {
          title: 'Backend Developer',
          company: 'Acme Tech',
          location: 'Hyderabad',
          source: 'naukri',
          url: 'https://www.naukri.com/other-222222',
          canonicalUrl: 'https://www.naukri.com/other-222222',
        },
        existing,
      ).kind,
    ).toBe('none');
  });

  it('builds verified encoded search URLs without credentials', () => {
    const naukriUrl = buildPlatformSearchUrl('naukri', {
      query: 'MERN Stack Developer',
      location: 'Hyderabad',
      preferredLocations: ['Hyderabad'],
      fresherOnly: true,
    });
    expect(naukriUrl).toContain('https://www.naukri.com/mern-stack-developer-jobs-in-hyderabad');
    expect(naukriUrl).toContain('experience=0');
  });
});

describe('Phase 06 Storage, Migrations & Scheduler Integration', () => {
  it('handles job/search CRUD, concurrent duplicate prevention, referential integrity, v3->v4 migration, and backup round-trip', async () => {
    const adapter = createBrowserStorageAdapter();
    const controller = new StorageController(adapter);
    await controller.initialize('system', NOW, true);

    // Concurrent duplicate captures -> only 1 succeeds
    const results = await Promise.allSettled([
      controller.createJobOpportunity(
        {
          title: 'MERN Developer',
          company: 'TechCo',
          url: 'https://www.naukri.com/mern-123456?utm_source=x',
          location: 'Hyderabad',
        },
        {},
        NOW,
      ),
      controller.createJobOpportunity(
        {
          title: 'MERN Developer',
          company: 'TechCo',
          url: 'https://www.naukri.com/mern-123456',
          location: 'Hyderabad',
        },
        {},
        NOW,
      ),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    expect(fulfilled).toHaveLength(1);

    const radar = await controller.getRadarState(NOW);
    const job = radar.jobs[0];
    expect(job).toBeDefined();
    if (!job) throw new Error('Expected job');

    // Referential integrity: cannot delete job referenced by an application
    await controller.createApplication({ jobId: job.id, status: 'preparing' }, {}, NOW);
    await expect(controller.deleteJobOpportunity(job.id, NOW)).rejects.toThrow(
      /referenced by an application/i,
    );

    // Saved search CRUD
    const { search } = await controller.createSavedSearch(
      {
        name: 'Hyd MERN',
        query: 'MERN Developer',
        preferredLocations: ['Hyderabad'],
        requiredSkills: ['React', 'Node.js'],
        preferredSkills: [],
        excludedKeywords: ['Senior'],
        fresherOnly: true,
      },
      NOW,
    );
    await controller.duplicateSavedSearch(search.id, NOW);
    expect((await controller.getRadarState(NOW)).savedSearches).toHaveLength(2);

    // v4 export & import round-trip
    const bundle = await controller.exportBackup(NOW);
    expect(bundle.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    await controller.resetWorkspace(NOW);
    expect((await controller.getRadarState(NOW)).jobs).toHaveLength(0);

    await controller.importBackup(JSON.stringify(bundle), NOW);
    expect((await controller.getRadarState(NOW)).jobs).toHaveLength(1);

    // v3 -> v4 backup upgrade
    const v3Backup = JSON.stringify({
      format: BACKUP_FORMAT_ID,
      schemaVersion: 3,
      exportedAt: NOW.toISOString(),
      data: {
        settings: {
          theme: 'system',
          graceWindowMinutes: 60,
          notificationsEnabled: true,
          naukriIntegrationEnabled: false,
          updatedAt: NOW.toISOString(),
        },
        profile: {
          drafts: [],
          activeDraftId: null,
          snapshots: [],
          sessions: [],
          observations: [],
        },
        radar: {
          savedSearches: [
            {
              id: 's-v3',
              name: 'Legacy Search',
              query: 'React',
              location: 'Hyderabad',
              requiredSkills: ['React'],
              preferredSkills: [],
              excludedKeywords: [],
              createdAt: NOW.toISOString(),
              updatedAt: NOW.toISOString(),
            },
          ],
          jobs: [
            {
              id: 'j-v3',
              title: 'React Dev',
              company: 'V3 Corp',
              url: 'https://www.naukri.com/v3-999999',
              fingerprint: 'v3 corp::react dev::',
              source: 'naukri',
              capturedAt: NOW.toISOString(),
            },
          ],
        },
        scheduler: { tasks: [], logs: [], completedKeys: [] },
        tracker: { applications: [] },
      },
    });
    await controller.importBackup(v3Backup, NOW);
    const migrated = await controller.getRadarState(NOW);
    expect(migrated.savedSearches[0]?.preferredLocations).toEqual(['Hyderabad']);
    expect(migrated.jobs[0]?.lifecycleStatus).toBe('new');
  });

  it('executes job_search reminders truthfully, consolidates duplicates, and rejects stale claims on reset', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    const t0 = new Date(2026, 10, 28, 9, 0, 0, 0);
    await controller.initialize('system', t0, true);
    vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValue();

    const { task } = await controller.createScheduledTask(
      {
        name: 'Morning Job Search',
        kind: 'job_search',
        timeOfDay: '10:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: true,
      },
      t0,
    );

    const day1 = new Date(2026, 10, 28, 10, 0, 0, 0);
    await handleFiredAlarm(controller, task.id, day1.getTime(), new Date(day1.getTime() + 100));
    const state1 = await controller.getRadarState(day1);
    expect(state1.jobs).toHaveLength(0); // Never claims fake job discovery
    expect(state1.searchReviews).toHaveLength(1);
    expect(state1.searchReviews[0]?.status).toBe('pending_review');

    // Duplicate reminder consolidates pending review while recording execution log
    const day2 = new Date(2026, 10, 29, 10, 0, 0, 0);
    await handleFiredAlarm(controller, task.id, day2.getTime(), new Date(day2.getTime() + 100));
    expect((await controller.getRadarState(day2)).searchReviews).toHaveLength(1);
    expect((await controller.getSchedulerState(day2)).scheduler.logs).toHaveLength(2);

    // In-flight reset invalidates claim
    const day3 = new Date(2026, 10, 30, 10, 0, 0, 0);
    const origStart = controller.startSearchReviewSession.bind(controller);
    vi.spyOn(controller, 'startSearchReviewSession').mockImplementationOnce(async (...args) => {
      await controller.resetWorkspace(day3);
      return origStart(...args);
    });
    const res = await executeTaskOccurrence(
      controller,
      task.id,
      `${task.id}:inflight`,
      'scheduled',
      day3,
      day3,
    );
    expect(res.executed).toBe(false);
    expect(res.reason).toBe('stale_claim');
  });
});

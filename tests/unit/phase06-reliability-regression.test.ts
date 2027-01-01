import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { detectJobDuplicate } from '@/src/features/radar/duplicates';
import { evaluateJobEligibility } from '@/src/features/radar/eligibility';
import { compareJobMatches, evaluateJobMatch } from '@/src/features/radar/matching';
import { parsePastedJobDescription, skillsMatch } from '@/src/features/radar/normalization';
import { handleFiredAlarm } from '@/src/features/scheduler/executor';
import {
  JobOpportunitySchema,
  StorageController,
  createBrowserStorageAdapter,
} from '@/src/shared/storage';

const NOW = new Date(2026, 10, 28, 10, 0, 0, 0);

describe('Phase 06 Independent Reliability Regression Suite', () => {
  it.each([
    ['1.5 years experience required.', 1.5, undefined],
    ['Minimum 0.5 years experience.', 0.5, undefined],
    ['1.5+ years experience required.', 1.5, undefined],
    ['1.5-2.5 years experience.', 1.5, 2.5],
    ['100 years experience required.', undefined, undefined],
  ])('parses complete numeric experience requirements: %s', (description, min, max) => {
    const parsed = parsePastedJobDescription(description);
    expect(parsed.minExperienceYears).toBe(min);
    expect(parsed.maxExperienceYears).toBe(max);
  });

  it('preserves explicit no-experience requirements and flags contradictory positive minimums', () => {
    const preferred = parsePastedJobDescription(
      'No prior experience required. 1+ years experience preferred.',
    );
    expect(preferred.minExperienceYears).toBe(0);
    expect(preferred.fresherEligibility).toBe('explicit_fresher');
  });

  it('flags no-experience wording alongside mandatory positive minimums', () => {
    const conflicting = parsePastedJobDescription(
      'No prior experience required. 1 year experience required.',
    );
    expect(conflicting.minExperienceYears).toBeUndefined();
    expect(conflicting.maxExperienceYears).toBeUndefined();
    expect(conflicting.fresherEligibility).toBe('unknown');
    expect(conflicting.warnings).toEqual(
      expect.arrayContaining([expect.stringMatching(/contradictory/i)]),
    );
  });

  it('only extracts standalone React when it is listed separately from React Native', () => {
    for (const skill of ['React-Native', 'React Native', 'react-native']) {
      expect(parsePastedJobDescription(skill).skills).toEqual(['React Native']);
    }
    expect(parsePastedJobDescription('React-Native and React.js').skills).toEqual([
      'React',
      'React Native',
    ]);
  });

  it('handles JD negation, preferred vs mandatory experience, internships with prior exp, contradictions, and node terminology', () => {
    // Freshers need not apply
    const negated = parsePastedJobDescription(
      'Backend Developer. Freshers need not apply. React and Node.js.',
    );
    expect(negated.fresherEligibility).toBe('experienced_only');

    // No prior experience required
    const noPrior = parsePastedJobDescription(
      'Junior Web Developer. No prior experience required. HTML, CSS, JavaScript.',
    );
    expect(noPrior.minExperienceYears).toBe(0);
    expect(noPrior.fresherEligibility).toBe('explicit_fresher');

    // Preferred but not mandatory experience
    const prefOnly = parsePastedJobDescription(
      'Frontend Engineer. 2+ years experience preferred, not mandatory. React.',
    );
    expect(prefOnly.minExperienceYears).toBeUndefined();
    expect(prefOnly.fresherEligibility).toBe('unknown');
    expect(prefOnly.warnings.length).toBeGreaterThan(0);

    // Minimum 3 years required
    const minThree = parsePastedJobDescription(
      'Software Engineer. Minimum 3 years required in TypeScript.',
    );
    expect(minThree.minExperienceYears).toBe(3);
    expect(minThree.fresherEligibility).toBe('experienced_only');

    // Internship requiring prior professional experience
    const expIntern = parsePastedJobDescription(
      'Paid Internship. 2+ years of professional experience required in React.',
    );
    expect(expIntern.employmentType).toBe('internship');
    expect(expIntern.fresherEligibility).toBe('experienced_only');
    expect(expIntern.warnings.length).toBeGreaterThan(0);

    // Contradictory fresher statements -> unknown + warning
    const contradictory = parsePastedJobDescription(
      'Freshers welcome! Note: Freshers need not apply for this role.',
    );
    expect(contradictory.fresherEligibility).toBe('unknown');
    expect(contradictory.warnings.length).toBeGreaterThan(0);

    // Multiple conflicting experience requirements -> unknown + warning
    const multiExp = parsePastedJobDescription(
      'Requirements: 0-2 years in frontend. Must have 4+ years in backend.',
    );
    expect(multiExp.minExperienceYears).toBeUndefined();
    expect(multiExp.warnings.length).toBeGreaterThan(0);

    // Unrelated "node" terminology must NOT extract Node.js
    const domNode = parsePastedJobDescription(
      'Work with DOM node traversal and cluster node monitoring.',
    );
    expect(domNode.skills).not.toContain('Node.js');
  });

  it('prevents false-positive skill matches across related technologies', () => {
    expect(skillsMatch('Java', 'JavaScript')).toBe(false);
    expect(skillsMatch('C', 'C++')).toBe(false);
    expect(skillsMatch('C', 'CSS')).toBe(false);
    expect(skillsMatch('React', 'React Native')).toBe(false);
    expect(skillsMatch('JavaScript', 'TypeScript')).toBe(false);
    expect(skillsMatch('SQL', 'NoSQL')).toBe(false);
    expect(skillsMatch('React.js', 'React')).toBe(true);
    expect(skillsMatch('Node', 'Node.js')).toBe(true);
  });

  it('computes information completeness accurately and handles experienced candidates cleanly', () => {
    const minimalJob = JobOpportunitySchema.parse({
      id: 'min-1',
      title: 'Developer',
      company: 'Acme',
      url: 'https://www.naukri.com/job-111111',
      fingerprint: 'acme::developer::',
      source: 'naukri',
      workArrangement: 'unknown',
      employmentType: 'unknown',
      requiredSkills: [],
      preferredSkills: [],
      mandatoryQualifications: [],
      fresherEligibility: 'unknown',
      availabilityStatus: 'unknown',
      lifecycleStatus: 'new',
      capturedAt: NOW.toISOString(),
    });

    const res = evaluateJobMatch(minimalJob, {
      targetRoles: ['Developer'],
      skills: ['React'],
      preferredLocations: ['Hyderabad'],
      mandatoryLocations: [],
      experienceYears: 0,
      preferredEmploymentTypes: [],
      remotePreference: 'any',
      fresherEligible: true,
      excludedKeywords: [],
    });

    expect(res.completenessPercent).toBe(20);
    expect(res.eligibility.state).toBe('review_required');
    expect(res.unknownWarnings.length).toBeGreaterThanOrEqual(3);

    // Experienced candidate with fresherEligible=true default does not get fresher-unknown warning on 2yr role
    const twoYrJob = JobOpportunitySchema.parse({
      ...minimalJob,
      id: 'exp-2',
      minExperienceYears: 2,
      fresherEligibility: 'experienced_only',
    });
    const expElig = evaluateJobEligibility(twoYrJob, {
      targetRoles: ['Developer'],
      skills: ['React'],
      preferredLocations: [],
      mandatoryLocations: [],
      experienceYears: 3,
      preferredEmploymentTypes: [],
      remotePreference: 'any',
      fresherEligible: true,
      excludedKeywords: [],
    });
    expect(expElig.state).toBe('eligible');

    // Incomplete job (e.g. missing employmentType -> unknownWarnings) must NOT get unqualified recommended=true
    // and must rank below a complete eligible job even if raw score is slightly higher
    const incompleteEligible = JobOpportunitySchema.parse({
      ...minimalJob,
      id: 'inc-elig',
      title: 'React Developer',
      requiredSkills: ['React'],
      fresherEligibility: 'explicit_fresher',
      location: 'Hyderabad',
      employmentType: 'unknown',
    });
    const completeEligible = JobOpportunitySchema.parse({
      ...minimalJob,
      id: 'comp-elig',
      title: 'React Developer',
      requiredSkills: ['React'],
      fresherEligibility: 'explicit_fresher',
      location: 'Hyderabad',
      employmentType: 'full_time',
    });
    const cand = {
      targetRoles: ['React Developer'],
      skills: ['React'],
      preferredLocations: ['Hyderabad'],
      mandatoryLocations: [],
      experienceYears: 0,
      preferredEmploymentTypes: ['full_time'] as Array<'full_time'>,
      remotePreference: 'any' as const,
      fresherEligible: true,
      excludedKeywords: [],
    };
    const mInc = evaluateJobMatch(incompleteEligible, cand);
    const mComp = evaluateJobMatch(completeEligible, cand);
    expect(mInc.recommended).toBe(false);
    expect(mComp.recommended).toBe(true);
    expect([mInc, mComp].sort(compareJobMatches)[0]).toBe(mComp);
  });

  it('scopes sourceJobId duplicates to platform and keeps bulk import atomic on invalid records', async () => {
    const existing = [
      JobOpportunitySchema.parse({
        id: 'j1',
        title: 'React Dev',
        company: 'Alpha',
        location: 'Hyderabad',
        url: 'https://www.naukri.com/job-123456',
        canonicalUrl: 'https://www.naukri.com/job-123456',
        sourceJobId: '123456',
        fingerprint: 'alpha::react dev::hyderabad',
        source: 'naukri',
        workArrangement: 'unknown',
        employmentType: 'unknown',
        requiredSkills: [],
        preferredSkills: [],
        mandatoryQualifications: [],
        fresherEligibility: 'unknown',
        availabilityStatus: 'unknown',
        lifecycleStatus: 'new',
        capturedAt: NOW.toISOString(),
      }),
    ];

    // Same numeric ID on a different platform is NOT an exact_source_id duplicate
    const crossPlatform = detectJobDuplicate(
      {
        title: 'Backend Dev',
        company: 'Beta',
        location: 'Hyderabad',
        source: 'linkedin',
        sourceJobId: '123456',
        url: 'https://www.linkedin.com/jobs/view/123456',
        canonicalUrl: 'https://www.linkedin.com/jobs/view/123456',
      },
      existing,
    );
    expect(crossPlatform.kind).toBe('none');

    // Atomic bulk import: invalid item #2 leaves existing jobs untouched
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    await controller.createJobOpportunity(
      {
        title: 'Existing Job',
        company: 'KeepCo',
        url: 'https://www.naukri.com/keep-999999',
      },
      {},
      NOW,
    );

    await expect(
      controller.importJobOpportunities(
        [
          {
            title: 'Valid Job',
            company: 'ValidCo',
            url: 'https://www.naukri.com/valid-888888',
          },
          {
            title: 'Bad URL Job',
            company: 'BadCo',
            url: 'https://user:pass@www.naukri.com/bad-777777',
          },
        ],
        NOW,
      ),
    ).rejects.toThrow(/Item #2 has an invalid URL/i);

    const state = await controller.getRadarState(NOW);
    expect(state.jobs).toHaveLength(1);
    expect(state.jobs[0]?.title).toBe('Existing Job');
  });

  it('handles job_search reminders with 0 saved searches and deleted searches safely', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    const t0 = new Date(2026, 10, 28, 9, 0, 0, 0);
    await controller.initialize('system', t0, true);
    vi.spyOn(fakeBrowser.notifications, 'create').mockResolvedValue();

    const { search } = await controller.createSavedSearch(
      {
        name: 'Temp Search',
        query: 'React',
        requiredSkills: [],
        preferredSkills: [],
        excludedKeywords: [],
      },
      t0,
    );
    const { task } = await controller.createScheduledTask(
      {
        name: 'Search Reminder',
        kind: 'job_search',
        timeOfDay: '10:00',
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        enabled: true,
        notificationsEnabled: false,
      },
      t0,
    );

    const day1 = new Date(2026, 10, 28, 10, 0, 0, 0);
    await handleFiredAlarm(controller, task.id, day1.getTime(), new Date(day1.getTime() + 100));
    expect((await controller.getRadarState(day1)).searchReviews[0]?.savedSearchIds).toEqual([
      search.id,
    ]);

    // Delete referenced search and trigger next reminder -> refreshes savedSearchIds cleanly
    await controller.deleteSavedSearch(search.id, day1);
    const day2 = new Date(2026, 10, 29, 10, 0, 0, 0);
    await handleFiredAlarm(controller, task.id, day2.getTime(), new Date(day2.getTime() + 100));
    const afterDelete = await controller.getRadarState(day2);
    expect(afterDelete.searchReviews).toHaveLength(1);
    expect(afterDelete.searchReviews[0]?.savedSearchIds).toEqual([]);
  });
});

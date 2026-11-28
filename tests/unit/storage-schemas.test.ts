import { describe, expect, it } from 'vitest';
import {
  ApplicationRecordSchema,
  JobOpportunitySchema,
  ProfileDraftSchema,
  SafeHttpUrlSchema,
  SavedSearchSchema,
  ScheduledTaskSchema,
  UserSettingsSchema,
  assertRecordSizesWithinLimit,
  CareerDotStorageError,
} from '@/src/shared/storage';

const NOW = '2026-11-28T00:00:00.000Z';

describe('storage schemas and validation', () => {
  it('accepts valid http and https URLs and rejects unsafe protocols', () => {
    expect(SafeHttpUrlSchema.safeParse('https://www.naukri.com/job-listings-123').success).toBe(
      true,
    );
    expect(SafeHttpUrlSchema.safeParse('http://localhost:3000/jobs').success).toBe(true);

    expect(SafeHttpUrlSchema.safeParse('javascript:alert(1)').success).toBe(false);
    expect(SafeHttpUrlSchema.safeParse('data:text/html,<script>alert(1)</script>').success).toBe(
      false,
    );
    expect(SafeHttpUrlSchema.safeParse('file:///etc/passwd').success).toBe(false);
    expect(SafeHttpUrlSchema.safeParse('not-a-url').success).toBe(false);
  });

  it('distinguishes missing optional fields from empty strings and invalid data', () => {
    const validJob = JobOpportunitySchema.safeParse({
      id: 'job-1',
      title: 'Senior Frontend Engineer',
      company: 'Acme Corp',
      url: 'https://example.com/jobs/1',
      fingerprint: 'fp-1',
      source: 'manual',
      capturedAt: NOW,
    });
    expect(validJob.success).toBe(true);

    const emptyLocation = JobOpportunitySchema.safeParse({
      id: 'job-1',
      title: 'Senior Frontend Engineer',
      company: 'Acme Corp',
      location: '   ',
      url: 'https://example.com/jobs/1',
      fingerprint: 'fp-1',
      source: 'manual',
      capturedAt: NOW,
    });
    expect(emptyLocation.success).toBe(false);

    const missingTitle = JobOpportunitySchema.safeParse({
      id: 'job-1',
      company: 'Acme Corp',
      url: 'https://example.com/jobs/1',
      fingerprint: 'fp-1',
      source: 'manual',
      capturedAt: NOW,
    });
    expect(missingTitle.success).toBe(false);
  });

  it('validates UserSettings, ProfileDraft, ScheduledTask, SavedSearch, and ApplicationRecord', () => {
    expect(
      UserSettingsSchema.safeParse({
        theme: 'dark',
        graceWindowMinutes: 60,
        notificationsEnabled: true,
        naukriIntegrationEnabled: false,
        updatedAt: NOW,
      }).success,
    ).toBe(true);

    expect(
      ProfileDraftSchema.safeParse({
        id: 'draft-1',
        name: 'Staff Frontend',
        headline: 'Staff TypeScript Engineer | React & Chrome Extensions',
        summary: 'Building local-first developer productivity tools.',
        skills: ['TypeScript', 'React'],
        projectHighlights: ['Built CareerDot'],
        targetRoles: ['Staff Frontend Engineer'],
        preferredLocations: ['Remote'],
        experienceYears: 7,
        createdAt: NOW,
        updatedAt: NOW,
      }).success,
    ).toBe(true);

    expect(
      ScheduledTaskSchema.safeParse({
        id: 'task-1',
        name: 'Weekly Profile Review',
        kind: 'profile_review',
        enabled: true,
        notificationsEnabled: true,
        weekdays: [1, 4],
        timeOfDay: '09:30',
        missedRunPolicy: 'notify_within_grace',
        createdAt: NOW,
        updatedAt: NOW,
      }).success,
    ).toBe(true);

    expect(
      SavedSearchSchema.safeParse({
        id: 'search-1',
        name: 'Remote TS Roles',
        query: 'TypeScript Engineer',
        requiredSkills: ['TypeScript'],
        preferredSkills: ['React'],
        excludedKeywords: ['Intern'],
        createdAt: NOW,
        updatedAt: NOW,
      }).success,
    ).toBe(true);

    // ApplicationRecord references jobId without duplicating job details
    const appResult = ApplicationRecordSchema.safeParse({
      id: 'app-1',
      jobId: 'job-1',
      status: 'applied',
      appliedAt: NOW,
      statusHistory: [{ status: 'applied', changedAt: NOW }],
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(appResult.success).toBe(true);
  });

  it('enforces conservative record-size limits', () => {
    expect(() => {
      assertRecordSizesWithinLimit({ small: { ok: true } }, 1024);
    }).not.toThrow();

    expect(() => {
      assertRecordSizesWithinLimit({ huge: 'x'.repeat(2048) }, 1024);
    }).toThrow(CareerDotStorageError);
  });
});

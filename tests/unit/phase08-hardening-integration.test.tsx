import { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { ApplicationsSection } from '@/src/features/applications/ApplicationsSection';
import { clearAllCareerDotAlarms } from '@/src/features/scheduler/alarms';
import { executeTaskOccurrence } from '@/src/features/scheduler/executor';
import { computeNextOccurrence } from '@/src/features/scheduler/recurrence';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import { STORAGE_KEYS, StorageController, createBrowserStorageAdapter } from '@/src/shared/storage';
import { Dialog } from '@/src/shared/ui';

describe('Phase 08 Hardening, Cross-Feature Integration & Accessibility', () => {
  beforeEach(() => {
    fakeBrowser.reset();
    vi.restoreAllMocks();
  });

  it('redacts unexpected non-CareerDot errors in runtime message router and handles alarm clear failures', async () => {
    const adapter = createBrowserStorageAdapter();
    const controller = new StorageController(adapter);
    vi.spyOn(controller, 'getSettings').mockRejectedValue(
      new Error('Internal TypeError: sensitive stack detail'),
    );

    const res = await handleRuntimeMessage(
      { type: 'STORAGE_GET_SETTINGS' },
      { id: 'ext-1', url: 'chrome-extension://ext-1/dashboard.html' },
      'ext-1',
      'chrome-extension://ext-1/',
      '0.1.0',
      controller,
    );
    expect(res).toEqual({
      ok: false,
      error: 'Unexpected background storage error.',
    });

    vi.spyOn(browser.alarms, 'getAll').mockRejectedValue(new Error('Alarms API unavailable'));
    await expect(clearAllCareerDotAlarms()).resolves.toBeUndefined();
  });

  it('completes end-to-end Profile, Radar, and Application workflows with ownership and timestamp guards', async () => {
    const now = new Date('2026-11-28T09:00:00.000Z');
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize(undefined, now);

    // 1. Profile workflow: draft -> maintenance session -> edit draft -> confirm selected fields
    const { draft } = await controller.createProfileDraft(
      {
        name: 'Primary',
        headline: 'Original Headline',
        summary: 'Original Summary',
        skills: ['TypeScript'],
        projectHighlights: ['Project A'],
        targetRoles: ['Frontend Engineer'],
        preferredLocations: ['Remote'],
        experienceYears: 2,
      },
      now,
    );

    const sessionRes = await controller.startMaintenanceSession(draft.id, 'manual', undefined, now);
    expect(sessionRes.session?.preparedDraft?.headline).toBe('Original Headline');

    await controller.updateProfileDraft(
      {
        id: draft.id,
        name: 'Primary',
        headline: 'Edited Draft Headline',
        summary: 'Original Summary',
        skills: ['TypeScript', 'React'],
        projectHighlights: ['Project A'],
        targetRoles: ['Frontend Engineer'],
        preferredLocations: ['Remote'],
        experienceYears: 2,
      },
      now,
    );

    const confirmed = await controller.updateMaintenanceSession(
      sessionRes.session?.id ?? '',
      'confirmed_complete',
      ['headline'],
      'Confirmed headline only',
      now,
    );
    expect(confirmed.profile.snapshots).toHaveLength(1);
    expect(confirmed.profile.snapshots[0]?.headline).toBe('Original Headline');
    expect(confirmed.profile.snapshots[0]?.summary).toBeUndefined();

    // 2. Radar -> Application -> Interview -> Reschedule -> Offer (closed)
    const { job } = await controller.createJobOpportunity(
      {
        title: 'Frontend Engineer',
        company: 'Orbit Labs',
        url: 'https://example.com/jobs/orbit-1',
        requiredSkills: ['TypeScript', 'React'],
      },
      {},
      now,
    );
    const { application } = await controller.createApplication(
      { jobId: job.id, status: 'preparing', profileDraftId: draft.id },
      {},
      now,
    );
    expect(application.appliedAt).toBeUndefined();

    const submitTime = new Date('2026-11-28T10:00:00.000Z');
    const submitted = await controller.updateApplication(
      { id: application.id, status: 'applied' },
      submitTime,
    );
    expect(submitted.application.appliedAt).toBe(submitTime.toISOString());

    // Close as rejected, then reopen -> original appliedAt must be preserved
    await controller.updateApplication(
      { id: application.id, status: 'rejected' },
      new Date('2026-11-28T11:00:00.000Z'),
    );
    const reopened = await controller.updateApplication(
      { id: application.id, status: 'interview' },
      new Date('2026-11-28T12:00:00.000Z'),
    );
    expect(reopened.application.appliedAt).toBe(submitTime.toISOString());

    // Add interview with future one-time reminder
    const interviewAt = '2026-12-01T14:00:00.000Z';
    const evRes = await controller.addApplicationEvent(
      {
        applicationId: application.id,
        kind: 'interview',
        title: 'Technical Round',
        scheduledAt: interviewAt,
        createReminder: true,
      },
      now,
    );
    expect(evRes.event.reminderTaskId).toBeTruthy();

    // Reschedule to past must fail
    await expect(
      controller.updateApplicationEvent(
        {
          applicationId: application.id,
          eventId: evRes.event.id,
          scheduledAt: '2026-11-01T10:00:00.000Z',
        },
        now,
      ),
    ).rejects.toThrow(/must be in the future/i);

    // Move to Offer (closed) -> cancels upcoming event & disables linked reminder
    const offered = await controller.updateApplication(
      { id: application.id, status: 'offer' },
      new Date('2026-12-02T10:00:00.000Z'),
    );
    expect(offered.application.events[0]?.status).toBe('cancelled');
    const sched = await controller.getSchedulerState();
    expect(sched.scheduler.tasks[0]?.enabled).toBe(false);

    // Closed application rejects new event with createReminder: true
    await expect(
      controller.addApplicationEvent(
        {
          applicationId: application.id,
          kind: 'follow_up',
          title: 'Follow up',
          scheduledAt: '2026-12-05T10:00:00.000Z',
          createReminder: true,
        },
        now,
      ),
    ).rejects.toThrow(/closed application/i);
  });

  it('finalizes stale running log on concurrent schedule revision change and computes DST-safe occurrences', async () => {
    const now = new Date(2026, 10, 28, 9, 0, 0, 0);
    const scheduledFor = new Date(2026, 10, 28, 10, 0, 0, 0);
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize(undefined, now);

    const { task } = await controller.createScheduledTask(
      {
        name: 'Profile Check',
        kind: 'profile_review',
        timeOfDay: '10:00',
        weekdays: [scheduledFor.getDay()],
        enabled: true,
        notificationsEnabled: true,
      },
      now,
    );

    // Simulate task disabled right after claim by bumping scheduleRevision in storage
    const originalStart = controller.startMaintenanceSession.bind(controller);
    vi.spyOn(controller, 'startMaintenanceSession').mockImplementationOnce(async (...args) => {
      await controller.toggleScheduledTask(task.id, false, now);
      return originalStart(...args);
    });

    const res = await executeTaskOccurrence(
      controller,
      task.id,
      `${task.id}:2026-11-28:10:00`,
      'scheduled',
      scheduledFor,
      now,
    );
    expect(res.executed).toBe(false);
    expect(res.reason).toBe('stale_claim');

    // No orphaned 'running' log remains
    const raw = await createBrowserStorageAdapter().get(STORAGE_KEYS.SCHEDULER);
    const logs = (raw[STORAGE_KEYS.SCHEDULER] as { logs: Array<{ status: string }> }).logs;
    expect(logs.some((l) => l.status === 'running')).toBe(false);

    // Next occurrence computation handles week rollover cleanly
    const next = computeNextOccurrence(
      { weekdays: [1], timeOfDay: '09:00', recurrenceMode: 'weekly' },
      new Date('2026-11-28T10:00:00'),
    );
    expect(next).not.toBeNull();
    expect(next?.getDay()).toBe(1);
  });

  it('restores focus when Dialog closes and displays Offer closed-status notice in ApplicationsSection', async () => {
    const user = userEvent.setup();

    function DialogHarness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button
            type="button"
            onClick={() => {
              setOpen(true);
            }}
          >
            Open Modal
          </button>
          <Dialog
            open={open}
            onClose={() => {
              setOpen(false);
            }}
            title="Test Dialog"
            description="Accessible dialog test"
          >
            <p>Modal content</p>
          </Dialog>
        </div>
      );
    }

    render(<DialogHarness />);
    const trigger = screen.getByRole('button', { name: 'Open Modal' });
    trigger.focus();
    await user.click(trigger);
    expect(screen.getByRole('heading', { name: 'Test Dialog' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Test Dialog' })).not.toBeInTheDocument();
    });
    expect(document.activeElement).toBe(trigger);

    // ApplicationsSection Offer closed-status consequence notice
    const nowIso = '2026-11-28T10:00:00.000Z';
    render(
      <ApplicationsSection
        loading={false}
        tracker={{
          applications: [
            {
              id: 'app-1',
              jobId: 'job-1',
              status: 'interview',
              source: 'job_radar',
              statusHistory: [],
              events: [],
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          ],
        }}
        jobs={[
          {
            id: 'job-1',
            title: 'Software Engineer',
            company: 'Acme',
            url: 'https://example.com/1',
            fingerprint: 'acme|software engineer',
            source: 'manual',
            workArrangement: 'unknown',
            employmentType: 'unknown',
            requiredSkills: [],
            preferredSkills: [],
            mandatoryQualifications: [],
            fresherEligibility: 'unknown',
            availabilityStatus: 'unknown',
            lifecycleStatus: 'shortlisted',
            capturedAt: nowIso,
          },
        ]}
        profile={{ drafts: [], activeDraftId: null, snapshots: [], sessions: [], observations: [] }}
        onChanged={() => Promise.resolve()}
      />,
    );

    const statusSelect = screen.getByLabelText('Application Status');
    await user.selectOptions(statusSelect, 'offer');
    expect(screen.getByText(/is a closed status/i)).toBeInTheDocument();
  });
});

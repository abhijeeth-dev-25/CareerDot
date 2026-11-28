import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { RadarSection } from '@/src/features/radar/RadarSection';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import { StorageController, createBrowserStorageAdapter } from '@/src/shared/storage';

const NOW = new Date(2026, 10, 28, 10, 0, 0, 0);
const RUNTIME_ID = 'careerdot-radar-ui-test';
const BASE_URL = `chrome-extension://${RUNTIME_ID}/`;

function wireRuntimeMock(controller: StorageController) {
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation((msg: unknown) => {
    return handleRuntimeMessage(
      msg,
      { id: RUNTIME_ID, url: `${BASE_URL}dashboard.html` },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
    ) as never;
  });
}

describe('RadarSection UI', () => {
  it('captures jobs via pasted JD extraction, warns on duplicates, filters/sorts, manages saved searches, and updates on profile change', async () => {
    const user = userEvent.setup();
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('system', NOW, true);
    wireRuntimeMock(controller);

    await controller.createProfileDraft(
      {
        name: 'MERN Fresher',
        headline: 'Full-stack MERN Developer',
        summary: 'React, Node.js, MongoDB.',
        skills: ['React', 'Node.js', 'MongoDB', 'TypeScript'],
        projectHighlights: ['Built CareerDot'],
        targetRoles: ['MERN Developer', 'React Developer'],
        preferredLocations: ['Hyderabad'],
        experienceYears: 0,
      },
      NOW,
    );

    let radar = await controller.getRadarState(NOW);
    let profile = await controller.getProfileState(NOW);

    const handleChanged = async () => {
      radar = await controller.getRadarState(NOW);
      profile = await controller.getProfileState(NOW);
      rerender(
        <RadarSection
          loading={false}
          radar={radar}
          profile={profile}
          onChanged={handleChanged}
          onOpenScheduler={vi.fn()}
          onOpenProfiles={vi.fn()}
        />,
      );
    };

    const { rerender } = render(
      <RadarSection
        loading={false}
        radar={radar}
        profile={profile}
        onChanged={handleChanged}
        onOpenScheduler={vi.fn()}
        onOpenProfiles={vi.fn()}
      />,
    );

    expect(screen.getByText(/Profile Draft: MERN Fresher/i)).toBeInTheDocument();

    // Add job via Paste JD
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    await user.click(screen.getByRole('radio', { name: 'Paste JD' }));
    await user.type(
      screen.getByLabelText(/Paste Job Description/i),
      'MERN Intern 0-1 years with React.js, Node.js, MongoDB. Freshers welcome.',
    );
    await user.click(screen.getByRole('button', { name: 'Extract Recognizable Fields' }));

    await user.type(screen.getByLabelText('Job Title'), 'MERN Developer');
    await user.type(screen.getByLabelText('Company'), 'Hyd Startup');
    await user.type(screen.getByLabelText('Job URL'), 'https://www.naukri.com/hyd-mern-123456');
    await user.type(screen.getByLabelText('Location'), 'Hyderabad');
    await user.click(screen.getByRole('button', { name: 'Save Job' }));

    await waitFor(() => {
      expect(screen.getByTestId('radar-job-list')).toHaveTextContent('MERN Developer');
    });
    expect(screen.getByTestId('radar-job-detail')).toHaveTextContent(/Skill Alignment/i);

    // Duplicate warning on similar job
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    await user.type(screen.getByLabelText('Job Title'), 'MERN Developer');
    await user.type(screen.getByLabelText('Company'), 'Hyd Startup');
    await user.type(screen.getByLabelText('Job URL'), 'https://wellfound.com/jobs/99999');
    await user.type(screen.getByLabelText('Location'), 'Hyderabad');
    await user.click(screen.getByRole('button', { name: 'Save Job' }));
    expect(screen.getByTestId('radar-duplicate-warning')).toHaveTextContent(/Possible duplicate/i);

    // Close modal via Escape
    await user.keyboard('{Escape}');

    // Create saved search and verify navigation buttons
    await user.click(screen.getByRole('radio', { name: /Saved Searches/i }));
    await user.click(screen.getByRole('button', { name: 'New Saved Search' }));
    await user.type(screen.getByLabelText('Search Name'), 'Hyderabad MERN');
    await user.type(screen.getByLabelText(/Search Query/i), 'MERN Developer');
    await user.click(screen.getByRole('button', { name: 'Save Search' }));

    await waitFor(() => {
      expect(screen.getByTestId('saved-search-list')).toHaveTextContent('Hyderabad MERN');
    });
    expect(screen.getByRole('button', { name: /Open on Naukri\.com/i })).toBeInTheDocument();

    // Active profile change recalculates eligibility/match
    const firstDraft = profile.drafts[0];
    if (!firstDraft) throw new Error('Expected draft');
    await controller.updateProfileDraft(
      {
        id: firstDraft.id,
        name: 'MERN Fresher',
        headline: 'Python Engineer',
        summary: 'Python only.',
        skills: ['Python'],
        projectHighlights: [],
        targetRoles: ['Backend Python'],
        preferredLocations: ['Delhi'],
        experienceYears: 0,
      },
      NOW,
    );
    await handleChanged();
    await user.click(screen.getByRole('radio', { name: /Opportunities/i }));
    expect(screen.getByTestId('radar-job-detail')).toHaveTextContent(/Missing required:/i);
  }, 15_000);
});

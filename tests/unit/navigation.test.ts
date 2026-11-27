import { describe, expect, it } from 'vitest';
import {
  buildDashboardUrl,
  DASHBOARD_SECTIONS,
  parseDashboardSection,
} from '@/src/shared/navigation/sections';

describe('dashboard navigation helpers', () => {
  it('parses all valid dashboard sections and falls back to overview', () => {
    for (const sec of DASHBOARD_SECTIONS) {
      expect(parseDashboardSection(`?section=${sec.id}`)).toBe(sec.id);
    }
    expect(parseDashboardSection('')).toBe('overview');
    expect(parseDashboardSection('?section=nonexistent')).toBe('overview');
  });

  it('builds deep-link URLs for overview and sub-sections', () => {
    expect(buildDashboardUrl('overview')).toContain('/dashboard.html');
    expect(buildDashboardUrl('overview')).not.toContain('?section=');
    expect(buildDashboardUrl('radar')).toContain('/dashboard.html?section=radar');
    expect(buildDashboardUrl('profiles')).toContain('/dashboard.html?section=profiles');
  });
});

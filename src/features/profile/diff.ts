import type { ProfileDraft, ProfileSnapshot } from '@/src/shared/storage';

export const NAUKRI_PROFILE_URL = 'https://www.naukri.com/mnjuser/profile' as const;

const ALLOWED_NAUKRI_HOSTS = new Set(['www.naukri.com', 'naukri.com']);
const ALLOWED_NAUKRI_PATHS = new Set(['/mnjuser/profile']);
const REDIRECT_QUERY_KEYS = new Set([
  'redirect',
  'redirect_uri',
  'redirecturl',
  'returnurl',
  'return_url',
  'next',
  'url',
  'goto',
  'target',
  'callback',
  'dest',
  'destination',
]);

/**
 * Validates that a navigation URL is a known verified HTTPS Naukri profile destination.
 * Rejects deceptive URL credentials, unexpected ports, untrusted paths, and redirect parameters.
 */
export function isAllowedNaukriUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username !== '' || parsed.password !== '') {
      return false;
    }
    if (parsed.port !== '') {
      return false;
    }
    if (!ALLOWED_NAUKRI_HOSTS.has(parsed.hostname)) {
      return false;
    }
    const normalizedPath = parsed.pathname.replace(/\/+$/, '') || '/';
    if (!ALLOWED_NAUKRI_PATHS.has(normalizedPath)) {
      return false;
    }
    for (const key of parsed.searchParams.keys()) {
      if (REDIRECT_QUERY_KEYS.has(key.toLowerCase())) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

export type FieldDiffKind = 'added' | 'modified' | 'removed' | 'unchanged';

export interface ProfileFieldDiff {
  field:
    | 'headline'
    | 'summary'
    | 'skills'
    | 'projectHighlights'
    | 'targetRoles'
    | 'preferredLocations'
    | 'experienceYears'
    | 'resumeReference';
  label: string;
  kind: FieldDiffKind;
  before: string;
  after: string;
}

function normalizeList(items: readonly string[]): string {
  return items.join(', ');
}

function compareTextField(
  field: ProfileFieldDiff['field'],
  label: string,
  beforeVal: string | undefined,
  afterVal: string | undefined,
): ProfileFieldDiff {
  const before = beforeVal?.trim() ?? '';
  const after = afterVal?.trim() ?? '';
  let kind: FieldDiffKind = 'unchanged';
  if (!before && after) {
    kind = 'added';
  } else if (before && !after) {
    kind = 'removed';
  } else if (before !== after) {
    kind = 'modified';
  }
  return { field, label, kind, before, after };
}

/**
 * Compares a ProfileDraft against a reference ProfileSnapshot (or null if none exists).
 */
export function compareProfileDraftWithSnapshot(
  draft: ProfileDraft,
  snapshot: ProfileSnapshot | null,
): ProfileFieldDiff[] {
  if (!snapshot) {
    return [
      compareTextField('headline', 'Resume Headline', undefined, draft.headline),
      compareTextField('summary', 'Profile Summary', undefined, draft.summary),
      compareTextField('skills', 'Key Skills', undefined, normalizeList(draft.skills)),
      compareTextField(
        'projectHighlights',
        'Project Highlights',
        undefined,
        draft.projectHighlights.join(' | '),
      ),
      compareTextField('targetRoles', 'Target Roles', undefined, normalizeList(draft.targetRoles)),
      compareTextField(
        'preferredLocations',
        'Preferred Locations',
        undefined,
        normalizeList(draft.preferredLocations),
      ),
      compareTextField(
        'experienceYears',
        'Experience (Years)',
        undefined,
        String(draft.experienceYears),
      ),
      compareTextField('resumeReference', 'Resume Reference', undefined, draft.resumeReference),
    ];
  }

  return [
    compareTextField('headline', 'Resume Headline', snapshot.headline, draft.headline),
    compareTextField('summary', 'Profile Summary', snapshot.summary, draft.summary),
    compareTextField(
      'skills',
      'Key Skills',
      snapshot.skills ? normalizeList(snapshot.skills) : undefined,
      normalizeList(draft.skills),
    ),
    compareTextField(
      'projectHighlights',
      'Project Highlights',
      snapshot.projectHighlights ? snapshot.projectHighlights.join(' | ') : undefined,
      draft.projectHighlights.join(' | '),
    ),
    compareTextField(
      'targetRoles',
      'Target Roles',
      snapshot.targetRoles ? normalizeList(snapshot.targetRoles) : undefined,
      normalizeList(draft.targetRoles),
    ),
    compareTextField(
      'preferredLocations',
      'Preferred Locations',
      snapshot.preferredLocations ? normalizeList(snapshot.preferredLocations) : undefined,
      normalizeList(draft.preferredLocations),
    ),
    compareTextField(
      'experienceYears',
      'Experience (Years)',
      snapshot.experienceYears !== undefined ? String(snapshot.experienceYears) : undefined,
      String(draft.experienceYears),
    ),
    compareTextField(
      'resumeReference',
      'Resume Reference',
      snapshot.resumeReference,
      draft.resumeReference,
    ),
  ];
}

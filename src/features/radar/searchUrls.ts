import { SafeHttpUrlSchema, type JobSource, type SavedSearch } from '@/src/shared/storage';

export interface PlatformSearchLink {
  platform: JobSource;
  label: string;
  url: string;
}

const PLATFORM_LABELS: Record<JobSource, string> = {
  naukri: 'Naukri.com',
  linkedin: 'LinkedIn Jobs',
  wellfound: 'Wellfound',
  indeed: 'Indeed India',
  company_career: 'Company Careers',
  manual: 'Manual',
  web: 'Web',
};

function slugifySegment(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Builds verified, encoded public search URLs for user-initiated navigation.
 * Never opens tabs automatically or uses unverified endpoints.
 */
export function buildPlatformSearchUrl(
  platform: JobSource,
  search: Pick<
    SavedSearch,
    'query' | 'location' | 'preferredLocations' | 'minExperienceYears' | 'fresherOnly'
  >,
): string | null {
  const query = search.query.trim();
  if (!query) return null;
  const location = (search.location ?? search.preferredLocations[0] ?? '').trim();

  let rawUrl: string;

  switch (platform) {
    case 'naukri': {
      const slug = slugifySegment(query) || 'developer';
      const locSlug = location ? `-in-${slugifySegment(location)}` : '';
      const url = new URL(`https://www.naukri.com/${slug}-jobs${locSlug}`);
      url.searchParams.set('k', query);
      if (location) {
        url.searchParams.set('l', location);
      }
      if (search.fresherOnly) {
        url.searchParams.set('experience', '0');
      } else if (search.minExperienceYears !== undefined) {
        url.searchParams.set('experience', String(Math.floor(search.minExperienceYears)));
      }
      rawUrl = url.toString();
      break;
    }
    case 'linkedin': {
      const url = new URL('https://www.linkedin.com/jobs/search/');
      url.searchParams.set('keywords', query);
      if (location) {
        url.searchParams.set('location', location);
      }
      if (search.fresherOnly) {
        url.searchParams.set('f_E', '1,2');
      }
      rawUrl = url.toString();
      break;
    }
    case 'wellfound': {
      const url = new URL('https://wellfound.com/jobs');
      const combined = location ? `${query} ${location}` : query;
      url.searchParams.set('query', combined);
      rawUrl = url.toString();
      break;
    }
    case 'indeed': {
      const url = new URL('https://in.indeed.com/jobs');
      url.searchParams.set('q', query);
      if (location) {
        url.searchParams.set('l', location);
      }
      rawUrl = url.toString();
      break;
    }
    default:
      return null;
  }

  const parsed = SafeHttpUrlSchema.safeParse(rawUrl);
  return parsed.success ? parsed.data : null;
}

export function buildSavedSearchLinks(search: SavedSearch): PlatformSearchLink[] {
  const links: PlatformSearchLink[] = [];
  for (const platform of search.platforms) {
    const url = buildPlatformSearchUrl(platform, search);
    if (url) {
      links.push({
        platform,
        label: PLATFORM_LABELS[platform],
        url,
      });
    }
  }
  return links;
}

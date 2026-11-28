import type { JobOpportunity, JobSource } from '@/src/shared/storage';
import { computeJobFingerprint, normalizeText } from './normalization';

export type DuplicateKind =
  'none' | 'exact_source_id' | 'exact_canonical_url' | 'possible_duplicate';

export interface DuplicateCheckResult {
  kind: DuplicateKind;
  matchedJob: JobOpportunity | null;
  reason: string;
}

export interface DuplicateCandidate {
  id?: string | undefined;
  title: string;
  company: string;
  location?: string | undefined;
  source: JobSource;
  sourceJobId?: string | undefined;
  canonicalUrl?: string | undefined;
  url: string;
}

/**
 * Deterministic duplicate detection distinguishing exact duplicates
 * (same sourceJobId or canonical URL) from possible duplicates (same normalized company/title/location).
 */
export function detectJobDuplicate(
  candidate: DuplicateCandidate,
  existingJobs: readonly JobOpportunity[],
): DuplicateCheckResult {
  for (const job of existingJobs) {
    if (candidate.id && job.id === candidate.id) {
      continue;
    }

    if (
      candidate.sourceJobId &&
      job.sourceJobId &&
      job.source === candidate.source &&
      job.sourceJobId === candidate.sourceJobId
    ) {
      return {
        kind: 'exact_source_id',
        matchedJob: job,
        reason: `Exact duplicate: matches ${job.source} job ID "${job.sourceJobId}".`,
      };
    }

    const candCanonical = candidate.canonicalUrl ?? candidate.url;
    const jobCanonical = job.canonicalUrl ?? job.url;
    if (candCanonical === jobCanonical) {
      return {
        kind: 'exact_canonical_url',
        matchedJob: job,
        reason: `Exact duplicate: matches canonical URL of "${job.title}" at ${job.company}.`,
      };
    }
  }

  const candFingerprint = computeJobFingerprint(
    candidate.company,
    candidate.title,
    candidate.location,
  );
  const candCompany = normalizeText(candidate.company);
  const candTitle = normalizeText(candidate.title);

  for (const job of existingJobs) {
    if (candidate.id && job.id === candidate.id) {
      continue;
    }

    if (job.fingerprint === candFingerprint) {
      return {
        kind: 'possible_duplicate',
        matchedJob: job,
        reason: `Possible duplicate: same company, title, and location as "${job.title}" at ${job.company}.`,
      };
    }

    if (
      normalizeText(job.company) === candCompany &&
      normalizeText(job.title) === candTitle &&
      (!candidate.location || !job.location)
    ) {
      return {
        kind: 'possible_duplicate',
        matchedJob: job,
        reason: `Possible duplicate: same company and title as "${job.title}" at ${job.company}.`,
      };
    }
  }

  return {
    kind: 'none',
    matchedJob: null,
    reason: 'No duplicate detected.',
  };
}

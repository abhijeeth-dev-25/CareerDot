import type { EmploymentType, JobOpportunity, RemotePreference } from '@/src/shared/storage';
import { normalizeText } from './normalization';

export type EligibilityState = 'eligible' | 'ineligible' | 'review_required';

export interface CandidateProfilePreferences {
  targetRoles: string[];
  skills: string[];
  preferredLocations: string[];
  mandatoryLocations: string[];
  experienceYears?: number | undefined;
  preferredEmploymentTypes: EmploymentType[];
  remotePreference: RemotePreference;
  fresherEligible: boolean;
  excludedKeywords: string[];
}

export interface EligibilityEvaluation {
  state: EligibilityState;
  reasons: string[];
  evidence: string[];
}

/**
 * Evaluates hard eligibility constraints separately from suitability scoring.
 * Never classifies an experienced-only role as eligible for a fresher, and never
 * assumes unknown experience requirements are fresher-friendly.
 */
export function evaluateJobEligibility(
  job: JobOpportunity,
  candidate: CandidateProfilePreferences,
): EligibilityEvaluation {
  const reasons: string[] = [];
  const evidence: string[] = [];
  let hasIneligible = false;
  let needsReview = false;

  const candidateExp = candidate.experienceYears;
  const isFresherCandidate =
    candidateExp === undefined ? candidate.fresherEligible : candidateExp < 1;

  // 1. Excluded keywords check
  const searchableText = normalizeText(
    [
      job.title,
      job.company,
      job.description ?? '',
      ...job.requiredSkills,
      ...job.preferredSkills,
    ].join(' '),
  );
  for (const kw of candidate.excludedKeywords) {
    const normKw = normalizeText(kw);
    if (normKw && searchableText.includes(normKw)) {
      hasIneligible = true;
      reasons.push(`Contains excluded keyword "${kw}".`);
      evidence.push(`Matched excluded keyword: ${kw}`);
    }
  }

  // 2. Experience & fresher eligibility
  if (job.fresherEligibility === 'experienced_only') {
    if (candidateExp === undefined || candidateExp < (job.minExperienceYears ?? 1)) {
      hasIneligible = true;
      reasons.push('Role is marked as experienced-only.');
      if (job.fresherEvidenceNote) {
        evidence.push(job.fresherEvidenceNote);
      }
    }
  }

  if (job.minExperienceYears !== undefined) {
    if (candidateExp === undefined) {
      needsReview = true;
      reasons.push(
        `Requires ${String(job.minExperienceYears)}+ years of professional experience; candidate experience is not set.`,
      );
      evidence.push(`Minimum experience required: ${String(job.minExperienceYears)} years.`);
    } else if (candidateExp < job.minExperienceYears) {
      hasIneligible = true;
      reasons.push(
        `Requires at least ${String(job.minExperienceYears)} years of professional experience (candidate has ${String(candidateExp)}).`,
      );
      evidence.push(
        `Professional experience gap: ${String(candidateExp)} vs ${String(job.minExperienceYears)} yrs required.`,
      );
    } else {
      evidence.push(
        `Meets minimum experience (${String(candidateExp)} >= ${String(job.minExperienceYears)} yrs).`,
      );
    }
  } else if (
    job.fresherEligibility !== 'explicit_fresher' &&
    job.fresherEligibility !== 'explicit_internship' &&
    isFresherCandidate
  ) {
    needsReview = true;
    reasons.push('Experience requirement is unknown; verify fresher eligibility before applying.');
    evidence.push('Experience range not specified in job record.');
  }

  if (
    job.fresherEligibility === 'explicit_fresher' ||
    job.fresherEligibility === 'explicit_internship'
  ) {
    evidence.push(
      job.fresherEvidenceNote ??
        (job.fresherEligibility === 'explicit_internship'
          ? 'Explicitly marked as an internship.'
          : 'Explicitly marked fresher-eligible.'),
    );
  }

  // 3. Mandatory qualifications
  if (job.mandatoryQualifications.length > 0) {
    needsReview = true;
    reasons.push(`Verify mandatory qualifications: ${job.mandatoryQualifications.join(', ')}.`);
    evidence.push(`Mandatory qualifications listed: ${job.mandatoryQualifications.join('; ')}`);
  }

  // 4. Hard location restrictions
  if (candidate.mandatoryLocations.length > 0 && job.workArrangement !== 'remote') {
    if (!job.location) {
      needsReview = true;
      reasons.push('Job location is unknown; verify against mandatory location constraint.');
    } else {
      const normJobLoc = normalizeText(job.location);
      const matchesMandatory = candidate.mandatoryLocations.some((loc) =>
        normJobLoc.includes(normalizeText(loc)),
      );
      if (!matchesMandatory) {
        hasIneligible = true;
        reasons.push(
          `Location "${job.location}" does not match mandatory locations (${candidate.mandatoryLocations.join(', ')}).`,
        );
        evidence.push(`Location mismatch: ${job.location}`);
      }
    }
  }

  // 5. Remote / Employment type restrictions
  if (candidate.remotePreference === 'remote_only') {
    if (job.workArrangement === 'onsite' || job.workArrangement === 'hybrid') {
      hasIneligible = true;
      reasons.push(`Work arrangement is ${job.workArrangement}, but preference is remote-only.`);
    } else if (job.workArrangement === 'unknown') {
      needsReview = true;
      reasons.push('Work arrangement is unknown; verify remote availability.');
    }
  } else if (candidate.remotePreference === 'onsite_only') {
    if (job.workArrangement === 'remote' || job.workArrangement === 'hybrid') {
      hasIneligible = true;
      reasons.push(`Work arrangement is ${job.workArrangement}, but preference is onsite-only.`);
    } else if (job.workArrangement === 'unknown') {
      needsReview = true;
      reasons.push('Work arrangement is unknown; verify onsite availability.');
    }
  }

  if (
    candidate.preferredEmploymentTypes.length > 0 &&
    job.employmentType !== 'unknown' &&
    !candidate.preferredEmploymentTypes.includes(job.employmentType)
  ) {
    hasIneligible = true;
    reasons.push(
      `Employment type "${job.employmentType}" is outside selected types (${candidate.preferredEmploymentTypes.join(', ')}).`,
    );
  }

  const state: EligibilityState = hasIneligible
    ? 'ineligible'
    : needsReview
      ? 'review_required'
      : 'eligible';

  if (state === 'eligible' && reasons.length === 0) {
    reasons.push('Meets all configured experience, location, and employment constraints.');
  }

  return { state, reasons, evidence };
}

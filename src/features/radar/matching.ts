import type { JobOpportunity } from '@/src/shared/storage';
import {
  evaluateJobEligibility,
  type CandidateProfilePreferences,
  type EligibilityEvaluation,
} from './eligibility';
import { normalizeText, skillsMatch } from './normalization';

/**
 * Product-default deterministic scoring weights (sum = 100).
 * These represent transparent heuristic alignment, not hiring or ATS probabilities.
 */
export const MATCH_WEIGHTS = {
  skills: 40,
  roleRelevance: 25,
  experienceAlignment: 15,
  locationPreference: 10,
  employmentType: 10,
} as const;

export interface MatchCategoryBreakdown {
  skills: number;
  roleRelevance: number;
  experienceAlignment: number;
  locationPreference: number;
  employmentType: number;
}

export interface JobMatchResult {
  overallScore: number;
  recommended: boolean;
  completenessPercent: number;
  breakdown: MatchCategoryBreakdown;
  matchedSkills: string[];
  missingRequiredSkills: string[];
  missingPreferredSkills: string[];
  eligibility: EligibilityEvaluation;
  matchReasons: string[];
  unknownWarnings: string[];
}

/**
 * Pure, deterministic job matching function.
 * - Evaluates eligibility separately and prevents ineligible jobs from being recommended.
 * - Distinguishes required skills from preferred skills.
 * - Uses exact alias matching (never unsafe substring matching).
 * - Reports missing/unknown fields transparently without inventing positive scores.
 */
export function evaluateJobMatch(
  job: JobOpportunity,
  candidate: CandidateProfilePreferences,
): JobMatchResult {
  const eligibility = evaluateJobEligibility(job, candidate);
  const matchReasons: string[] = [];
  const unknownWarnings: string[] = [];

  // 1. Technical skill match (40%) — required skills weighted 75%, preferred 25% when both exist
  const matchedSkills: string[] = [];
  const missingRequiredSkills: string[] = [];
  const missingPreferredSkills: string[] = [];

  const candidateSkills = candidate.skills;
  const reqSkills = job.requiredSkills;
  const prefSkills = job.preferredSkills;

  for (const req of reqSkills) {
    if (candidateSkills.some((cs) => skillsMatch(cs, req))) {
      matchedSkills.push(req);
    } else {
      missingRequiredSkills.push(req);
    }
  }
  for (const pref of prefSkills) {
    if (candidateSkills.some((cs) => skillsMatch(cs, pref))) {
      if (!matchedSkills.some((m) => skillsMatch(m, pref))) {
        matchedSkills.push(pref);
      }
    } else {
      missingPreferredSkills.push(pref);
    }
  }

  let skillsScore = 0;
  if (reqSkills.length === 0 && prefSkills.length === 0) {
    unknownWarnings.push('No required or preferred skills listed on this job.');
  } else if (candidateSkills.length === 0) {
    unknownWarnings.push('No candidate skills configured to compare against.');
  } else if (reqSkills.length > 0 && prefSkills.length > 0) {
    const reqRatio = (reqSkills.length - missingRequiredSkills.length) / reqSkills.length;
    const prefRatio = (prefSkills.length - missingPreferredSkills.length) / prefSkills.length;
    skillsScore = Math.round(MATCH_WEIGHTS.skills * (reqRatio * 0.75 + prefRatio * 0.25));
  } else if (reqSkills.length > 0) {
    const reqRatio = (reqSkills.length - missingRequiredSkills.length) / reqSkills.length;
    skillsScore = Math.round(MATCH_WEIGHTS.skills * reqRatio);
  } else {
    const prefRatio = (prefSkills.length - missingPreferredSkills.length) / prefSkills.length;
    skillsScore = Math.round(MATCH_WEIGHTS.skills * prefRatio);
  }

  if (matchedSkills.length > 0) {
    matchReasons.push(`Matched skills: ${matchedSkills.join(', ')}.`);
  }

  // 2. Target role relevance (25%)
  let roleScore = 0;
  const normTitle = normalizeText(job.title);
  if (candidate.targetRoles.length === 0) {
    unknownWarnings.push('No target roles configured in profile or radar preferences.');
  } else {
    const exactOrPhraseHit = candidate.targetRoles.some((role) => {
      const normRole = normalizeText(role);
      return normRole.length > 0 && normTitle.includes(normRole);
    });
    if (exactOrPhraseHit) {
      roleScore = MATCH_WEIGHTS.roleRelevance;
      matchReasons.push(`Title aligns with target role "${job.title}".`);
    } else {
      const roleTokens = new Set(
        candidate.targetRoles
          .flatMap((r) => normalizeText(r).split(/\s+/))
          .filter((w) => w.length >= 3),
      );
      const titleTokens = normTitle.split(/\s+/).filter((w) => w.length >= 3);
      const overlap = titleTokens.filter((t) => roleTokens.has(t));
      if (overlap.length > 0) {
        const ratio = Math.min(1, overlap.length / Math.max(1, titleTokens.length));
        roleScore = Math.round(MATCH_WEIGHTS.roleRelevance * ratio);
        matchReasons.push(`Partial role keyword overlap (${overlap.join(', ')}).`);
      }
    }
  }

  // 3. Experience alignment (15%)
  let expScore = 0;
  const candExp = candidate.experienceYears;
  if (job.minExperienceYears === undefined && job.fresherEligibility === 'unknown') {
    unknownWarnings.push('Experience range is unknown.');
  } else if (
    (job.fresherEligibility === 'explicit_fresher' ||
      job.fresherEligibility === 'explicit_internship') &&
    (candExp === undefined || candExp <= 1)
  ) {
    expScore = MATCH_WEIGHTS.experienceAlignment;
    matchReasons.push('Explicitly suitable for freshers/entry-level candidates.');
  } else if (candExp !== undefined && job.minExperienceYears !== undefined) {
    const maxExp = job.maxExperienceYears ?? job.minExperienceYears + 3;
    if (candExp >= job.minExperienceYears && candExp <= maxExp) {
      expScore = MATCH_WEIGHTS.experienceAlignment;
      matchReasons.push('Experience falls within the stated range.');
    } else if (candExp > maxExp) {
      expScore = Math.round(MATCH_WEIGHTS.experienceAlignment * 0.5);
    }
  }

  // 4. Location preference (10%)
  let locationScore = 0;
  if (job.workArrangement === 'remote' && candidate.remotePreference !== 'onsite_only') {
    locationScore = MATCH_WEIGHTS.locationPreference;
    matchReasons.push('Remote work arrangement matches preference.');
  } else if (!job.location) {
    unknownWarnings.push('Job location is not specified.');
  } else if (candidate.preferredLocations.length > 0) {
    const normLoc = normalizeText(job.location);
    if (candidate.preferredLocations.some((l) => normLoc.includes(normalizeText(l)))) {
      locationScore = MATCH_WEIGHTS.locationPreference;
      matchReasons.push(`Location "${job.location}" matches preferred locations.`);
    }
  }

  // 5. Employment type preference (10%)
  let employmentScore = 0;
  if (job.employmentType === 'unknown') {
    unknownWarnings.push('Employment type is unknown.');
  } else if (
    candidate.preferredEmploymentTypes.length === 0 ||
    candidate.preferredEmploymentTypes.includes(job.employmentType)
  ) {
    employmentScore = MATCH_WEIGHTS.employmentType;
  }

  const breakdown: MatchCategoryBreakdown = {
    skills: skillsScore,
    roleRelevance: roleScore,
    experienceAlignment: expScore,
    locationPreference: locationScore,
    employmentType: employmentScore,
  };

  const rawTotal =
    breakdown.skills +
    breakdown.roleRelevance +
    breakdown.experienceAlignment +
    breakdown.locationPreference +
    breakdown.employmentType;

  let knownSignals = 1; // title is always present
  if (reqSkills.length > 0 || prefSkills.length > 0) knownSignals += 1;
  if (job.minExperienceYears !== undefined || job.fresherEligibility !== 'unknown')
    knownSignals += 1;
  if (job.location || job.workArrangement !== 'unknown') knownSignals += 1;
  if (job.employmentType !== 'unknown') knownSignals += 1;
  const completenessPercent = Math.round((knownSignals / 5) * 100);

  const rawScore = Math.min(100, Math.max(0, rawTotal));
  const isStrongRecommendation =
    eligibility.state === 'eligible' && completenessPercent >= 60 && unknownWarnings.length === 0;

  return {
    overallScore: rawScore,
    recommended: isStrongRecommendation,
    completenessPercent,
    breakdown,
    matchedSkills,
    missingRequiredSkills,
    missingPreferredSkills,
    eligibility,
    matchReasons,
    unknownWarnings,
  };
}

const ELIGIBILITY_RANK: Record<EligibilityEvaluation['state'], number> = {
  eligible: 0,
  review_required: 1,
  ineligible: 2,
};

/**
 * Ranks eligible, complete opportunities ahead of incomplete/uncertain ones,
 * and always ranks ineligible opportunities below eligible/review_required.
 */
export function compareJobMatches(a: JobMatchResult, b: JobMatchResult): number {
  const rankDiff = ELIGIBILITY_RANK[a.eligibility.state] - ELIGIBILITY_RANK[b.eligibility.state];
  if (rankDiff !== 0) {
    return rankDiff;
  }
  if (a.recommended !== b.recommended) {
    return a.recommended ? -1 : 1;
  }
  const scoreDiff = b.overallScore - a.overallScore;
  if (scoreDiff !== 0) {
    return scoreDiff;
  }
  return b.completenessPercent - a.completenessPercent;
}

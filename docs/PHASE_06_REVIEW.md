# CareerDot — Phase 06 Independent Job Radar Reliability Review

## Review Scope

Focused independent reliability, accuracy, security, and usability review of Phase 06 (Job Radar & Deterministic Matching Engine) covering pasted JD parsing accuracy, eligibility evaluation, deterministic matching & completeness, skill normalization, duplicate detection, storage/import safety, scheduler integration, and `RadarSection` usability.

## 1. Confirmed Defects & Fixes Implemented

### 1.1 JD Parsing Negation, Modifiers, and Contradictions ([normalization.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/radar/normalization.ts))

- **Defect**: `parsePastedJobDescription()` previously missed negation (`"Freshers need not apply"`), `"No prior experience required"`, `"Minimum 3 years required"`, `"preferred, not mandatory"` modifiers, internships requiring prior professional experience, and multiple conflicting experience/fresher statements.
- **Fix**: Added `extractExperienceSignals()` with `PREFERRED_MODIFIER_RE` to separate mandatory vs preferred experience mentions, detect explicit fresher negation (`fresherRejected`), detect `"No prior experience required"` (`minExperienceYears: 0`), detect multiple conflicting experience ranges, classify internships with `minExperienceYears >= 1` as `experienced_only` + warning, and preserve `unknown` / `undefined` with `warnings[]` whenever statements conflict.

### 1.2 Eligibility Fresher Candidate Guard ([eligibility.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/radar/eligibility.ts))

- **Defect**: `isFresherCandidate` evaluated `candidateExp === undefined || candidateExp < 1 || candidate.fresherEligible`, which could treat an experienced candidate (`candidateExp >= 1`) as fresher-classified if `fresherEligible` defaulted to `true`.
- **Fix**: Updated to `candidateExp === undefined ? candidate.fresherEligible : candidateExp < 1`.

### 1.3 Information Completeness Indicator ([matching.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/radar/matching.ts), [RadarSection.tsx](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/radar/RadarSection.tsx))

- **Defect**: `evaluateJobMatch()` emitted `unknownWarnings` but lacked an explicit completeness metric in the UI.
- **Fix**: Added `completenessPercent` (proportion of 5 key job fields: title, skills, experience/fresher evidence, location/work arrangement, employment type) to `JobMatchResult` and surfaced it alongside Match Score in `RadarSection.tsx`.

### 1.4 Atomic Bulk Import Failure Handling ([controller.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/shared/storage/controller.ts))

- **Defect**: `importJobOpportunities()` used raw `JobOpportunitySchema.parse()` and unguarded `canonicalizeJobUrl()`, throwing raw `ZodError`/`Error` without item index context.
- **Fix**: Validated each item with index-aware `CareerDotStorageError('VALIDATION_FAILED', ...)` before committing `adapter.set()`, ensuring atomic rejection of invalid batches while leaving existing jobs untouched and skipping exact/possible duplicates on valid batches.

### 1.5 Add Job Unsaved Input Preservation & Extraction Warnings ([RadarSection.tsx](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/radar/RadarSection.tsx))

- **Defect**: Re-opening `Add Job` after an accidental backdrop/Escape close called `resetJobForm()` and discarded typed/pasted input; `parsePastedJobDescription` warnings were not surfaced.
- **Fix**: Preserved draft input across accidental modal closes (clearing only on explicit `Cancel` or successful save) and rendered `extractionWarnings` via `StatusIndicator` in `Paste JD` mode.

## 2. Accessible Source Files & Key Excerpts

- [normalization.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/radar/normalization.ts) — `normalizeSkill`, `skillsMatch`, `canonicalizeJobUrl`, `computeJobFingerprint`, `parsePastedJobDescription`
- [eligibility.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/radar/eligibility.ts) — `evaluateJobEligibility`
- [matching.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/radar/matching.ts) — `MATCH_WEIGHTS`, `evaluateJobMatch`, `compareJobMatches`
- [duplicates.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/radar/duplicates.ts) — `detectJobDuplicate`
- [controller.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/shared/storage/controller.ts) — `createJobOpportunity`, `updateJobOpportunity`, `deleteJobOpportunity`, `importJobOpportunities`, `startSearchReviewSession`
- [RadarSection.tsx](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/radar/RadarSection.tsx) — Job Radar UI & profile integration

### Key Excerpt — `MATCH_WEIGHTS` & `evaluateJobMatch` (`src/features/radar/matching.ts`)

```ts
export const MATCH_WEIGHTS = {
  skills: 40,
  roleRelevance: 25,
  experienceAlignment: 15,
  locationPreference: 10,
  employmentType: 10,
} as const;
```

## 3. Matching & Eligibility Test Examples

- **Contradictory JD**: `"Freshers welcome! Note: Freshers need not apply."` -> `fresherEligibility: 'unknown'`, `warnings.length > 0` (requires user review).
- **Preferred vs Mandatory**: `"2+ years experience preferred, not mandatory."` -> `minExperienceYears: undefined`, `fresherEligibility: 'unknown'`, `warnings.length > 0`.
- **Substring False-Positive Guards**: `skillsMatch('Java', 'JavaScript') === false`, `skillsMatch('C', 'C++') === false`, `skillsMatch('C', 'CSS') === false`, `skillsMatch('React', 'React Native') === false`, `skillsMatch('SQL', 'NoSQL') === false`.
- **Minimal Job Completeness**: Job with title only (`skills: []`, unknown exp/location/employment) -> `completenessPercent: 20`, `eligibility.state: 'review_required'`, `overallScore` not inflated.

## 4. Regression Tests & Quality Gates

- **Regression Suite**: [phase06-reliability-regression.test.ts](file:///Users/abhijeethkar/Desktop/CareerDot/tests/unit/phase06-reliability-regression.test.ts) (5 tests) + [radar-engine.test.ts](file:///Users/abhijeethkar/Desktop/CareerDot/tests/unit/radar-engine.test.ts) (7 tests) + [radar-ui.test.tsx](file:///Users/abhijeethkar/Desktop/CareerDot/tests/unit/radar-ui.test.tsx) (1 test).
- `npm run lint`: **passed** (0 errors, 0 warnings)
- `npm run format:check`: **passed**
- `npm run typecheck`: **passed**
- `npm run test`: **passed** (**24 test files, 116/116 tests**)
- `npm run build`: **passed** (`.output/chrome-mv3`, **669.48 kB**)
- **Generated Manifest** ([manifest.json](file:///Users/abhijeethkar/Desktop/CareerDot/.output/chrome-mv3/manifest.json)): `manifest_version: 3`, `minimum_chrome_version: "114"`, `permissions: ["storage", "alarms", "notifications"]`, zero `host_permissions`.
- Playwright E2E: retained as CI-only per ADR-009; zero additional browsers downloaded locally.

## 5. Remaining Limitations

- Conservative regex-based JD extraction does not cover arbitrary multi-clause prose; uncertain/contradictory inputs intentionally fall back to `unknown` for user review.
- `detectJobDuplicate()` intentionally treats cross-platform listings with identical company + title + location as `'possible_duplicate'` (requiring user confirmation) rather than auto-merging, to avoid merging distinct vacancies.
- No automatic job fetching/scraping; all remote job checks remain user-initiated.

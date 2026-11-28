# CareerDot — Phase 05 Independent Profile Manager Reliability Review

## Review Scope

Focused independent reliability, security, and usability review of the Phase 05 User-Assisted Naukri Profile Manager covering platform permission assessment (ADR-013), scheduler and workspace isolation, maintenance session consistency, draft and history integrity, pending review management, `ProfilesSection` UX & accessibility, storage/backup migration & URL security, and regression test coverage.

## 1. Platform Permission Assessment (ADR-013)

- **Official Sources**:
  - Naukri.com Terms and Conditions (Info Edge (India) Ltd.): `https://www.naukri.com/termsconditions`
  - Naukri.com Privacy Policy (Info Edge (India) Ltd.): `https://www.naukri.com/privacypolicy`
  - Naukri.com User Profile Destination: `https://www.naukri.com/mnjuser/profile`
- **Explicitly Prohibited Interactions**:
  - Automated data extraction, crawling, or scraping using spiders, crawlers, robots, scrapers, or HTML parsers.
  - Circumventing or disabling technological access controls (`robots.txt`, CAPTCHAs, rate-limiting, IP blocks).
  - Interfering with site infrastructure or imposing disproportionate load; framing or mirroring; unauthorized access to systems or accounts.
- **Unverified Authorization**:
  - Unattended or programmatic profile modifications via third-party browser extensions (even within an authenticated user session) or undocumented/private Naukri APIs without explicit written authorization or an official partner/OAuth API from Info Edge (India) Ltd.
- **Decision**: Retain the user-assisted local workflow with **zero host permissions**, allowlisted HTTPS navigation, user-initiated copy-to-clipboard, and explicit user confirmation of updated fields. No anti-bot evasion or unattended remote profile updates are implemented.

## 2. Confirmed Defects & Fixes Implemented

### 2.1 Obsolete Execution Claims Creating Maintenance Sessions (`src/features/scheduler/executor.ts`, `src/shared/storage/controller.ts`)

- **Defect**: `executeTaskOccurrence()` called `controller.startMaintenanceSession(undefined, triggerSource, executionKey, now)` without passing or validating the execution claim (`taskId`, `workspaceEpoch`, `scheduleRevision`). If a workspace reset, backup import, schedule deletion, or schedule revision change occurred between `claimTaskExecution()` and `startMaintenanceSession()`, an obsolete claim could still persist a `MaintenanceSession` into the new/modified workspace.
- **Fix**: Added `MaintenanceExecutionClaim` (`taskId`, `workspaceEpoch`, `scheduleRevision`) to `startMaintenanceSession()`. Inside `enqueueWrite`, `startMaintenanceSession()` validates `meta.workspaceEpoch`, task existence in `STORAGE_KEYS.SCHEDULER`, and (for non-manual triggers) `task.enabled` and `task.scheduleRevision`. Obsolete claims return `{ session: null, created: false, skippedReason: 'stale_claim' }`, and `executor.ts` aborts early without sending stale notifications.

### 2.2 Draft Mutation During Active Maintenance & Unconfirmed Field Leakage (`src/shared/storage/schemas.ts`, `src/shared/storage/controller.ts`, `src/features/profile/ProfilesSection.tsx`)

- **Defect**:
  1. `MaintenanceSessionSchema` stored only `draftId` and `draftName`, and `updateMaintenanceSession()` read the live draft at confirmation time—so editing or deleting the underlying draft after starting maintenance silently changed or dropped the confirmed content.
  2. `updateMaintenanceSession()` copied all fields from the draft into `naukri_confirmed` snapshots even when the user only confirmed a subset of fields (e.g., `['headline']`).
  3. `updateMaintenanceSession()` did not validate state transitions, allowing duplicate confirmation, repeated `completedAt`/`lastConfirmedRemoteUpdateAt` updates, and duplicate `naukri_confirmed` snapshots.
- **Fix**:
  1. Added `PreparedProfileDraftSchema` and optional `preparedDraft` on `MaintenanceSessionSchema`, frozen at `startMaintenanceSession()` time.
  2. Enforced `ALLOWED_SESSION_TRANSITIONS` in `updateMaintenanceSession()`, rejecting any transition out of terminal states (`confirmed_complete`, `no_changes_required`, `cancelled`, `failed`) and requiring at least one valid `ProfileFieldKey` for `confirmed_complete`.
  3. Built `naukri_confirmed` snapshots from `existing.preparedDraft` **only** for `confirmedFields`, preserving the latest prior `naukri_confirmed` snapshot's values (or `'(Not yet confirmed on Naukri)'` / empty defaults if none exists) for unconfirmed fields.
  4. Exposed all 8 profile fields in the `Confirm Naukri Profile Update` dialog and disabled confirmation when 0 fields are selected or when a session has no prepared draft.

### 2.3 Draft Deletion, Max-Draft Restoration & Retention Protection (`src/shared/storage/controller.ts`, `src/shared/storage/repositories.ts`, `src/features/profile/ProfilesSection.tsx`)

- **Defect**:
  1. `createProfileDraft`, `duplicateProfileDraft`, and `restoreSnapshotToDraft` relied on raw Zod `max(20)` errors, and `ProfilesSection.tsx` ignored `res.ok === false` on `restoreSnapshotClient`, falsely displaying a success banner when restoration failed.
  2. `startMaintenanceSession()` used `.slice(-MAX_MAINTENANCE_SESSIONS)`, which could evict an active/pending session if 100 terminal sessions followed it.
- **Fix**:
  1. Added explicit `MAX_PROFILE_DRAFTS` guards throwing `CareerDotStorageError('VALIDATION_FAILED', ...)` without discarding user-authored drafts, and fixed `ProfilesSection.tsx` to display `res.error` on restore failure.
  2. Added `applyMaintenanceSessionRetention()` in `repositories.ts` to evict oldest terminal sessions first while preserving active/pending sessions (`review_pending`, `ready_for_review`, `changes_prepared`).

### 2.4 Duplicate Pending Reviews & Draftless Scheduled Reviews (`src/shared/storage/controller.ts`)

- **Defect**: Repeated scheduled `profile_review` runs before completion accumulated redundant `review_pending` sessions for the same draft. Additionally, a draftless `review_pending` session had no guard preventing `confirmed_complete`.
- **Fix**: `startMaintenanceSession()` consolidates active pending sessions (`review_pending`, `ready_for_review`, `changes_prepared`) sharing the same target `draftId` (or `null`), updating `updatedAt` without creating duplicates while `executor.ts` continues recording truthful `ExecutionLog` entries. `updateMaintenanceSession()` rejects `confirmed_complete` when no `preparedDraft` or live draft exists.

### 2.5 Backup Session Cancellation & Strict Naukri URL Validation (`src/shared/storage/controller.ts`, `src/features/profile/diff.ts`)

- **Defect**:
  1. `importBackup()` cancelled `review_pending` and `changes_prepared` sessions, but missed `ready_for_review`.
  2. `isAllowedNaukriUrl()` only checked `https:` and hostname, allowing deceptive URL credentials (`user:pass@`), unexpected ports (`:8443`), arbitrary paths, and redirect query parameters.
- **Fix**:
  1. Updated `importBackup()` to cancel all `ACTIVE_MAINTENANCE_STATUSES` (`review_pending`, `ready_for_review`, `changes_prepared`) with `completedAt`.
  2. Hardened `isAllowedNaukriUrl()` to require `https:`, no `username`/`password`, no explicit `port`, allowlisted hostname (`www.naukri.com` / `naukri.com`), exact `/mnjuser/profile` path, and no redirect/callback query parameters.

### 2.6 `ProfilesSection` UX & State Synchronization (`src/features/profile/ProfilesSection.tsx`)

- **Defect**: Editor form state did not track unsaved edits, did not protect against accidental loss when switching drafts or clicking `New`, and did not re-sync when the active draft was deleted or updated externally.
- **Fix**: Derived `form` from `draftEdits ?? baselineForm` (avoiding `setState` in `useEffect`), added `Unsaved local edits` / `Saved locally` `StatusIndicator` badges, added an accessible `Discard Unsaved Draft Changes?` confirmation dialog when switching drafts or starting a new draft while dirty, added item counts for skills/projects and client-side limit validation, and synced editor state cleanly on active draft deletion or concurrent updates.

## 3. Source Files & Key Implementation Excerpts

Accessible source files modified/reviewed:

- [schemas.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/shared/storage/schemas.ts) — `ProfileFieldKeySchema`, `PreparedProfileDraftSchema`, `MaintenanceSessionSchema`, `ProfileDraftSchema`, `ProfileSnapshotSchema`, `ProfileCollectionSchema`
- [repositories.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/shared/storage/repositories.ts) — `applyProfileSnapshotRetention`, `applyMaintenanceSessionRetention`
- [controller.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/shared/storage/controller.ts) — `MaintenanceExecutionClaim`, `ALLOWED_SESSION_TRANSITIONS`, `startMaintenanceSession`, `updateMaintenanceSession`, `importBackup`, `restoreSnapshotToDraft`, `deleteProfileDraft`
- [executor.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/scheduler/executor.ts) — `executeTaskOccurrence` claim propagation and `stale_claim` abort
- [diff.ts](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/profile/diff.ts) — hardened `isAllowedNaukriUrl`, `compareProfileDraftWithSnapshot`
- [ProfilesSection.tsx](file:///Users/abhijeethkar/Desktop/CareerDot/src/features/profile/ProfilesSection.tsx) — dirty tracking, switch guard dialog, restore error handling, 8-field partial confirmation modal
- [DECISIONS.md](file:///Users/abhijeethkar/Desktop/CareerDot/docs/DECISIONS.md) — updated ADR-013 with official Naukri URLs and permission boundaries
- [phase05-reliability-regression.test.tsx](file:///Users/abhijeethkar/Desktop/CareerDot/tests/unit/phase05-reliability-regression.test.tsx) — Phase 05 regression suite

### Key Excerpt — `executor.ts` Claim Propagation

```ts
if (claim.task.kind === 'profile_review') {
  const sessionResult = await controller.startMaintenanceSession(
    undefined,
    triggerSource,
    executionKey,
    now,
    {
      taskId: claim.task.id,
      workspaceEpoch: claim.workspaceEpoch,
      scheduleRevision: claim.scheduleRevision,
    },
  );
  if (sessionResult.skippedReason === 'stale_claim') {
    return { executed: false, reason: 'stale_claim' };
  }
}
```

### Key Excerpt — `schemas.ts` Frozen Session Draft

```ts
export const PreparedProfileDraftSchema = z.object({
  headline: z.string().trim().min(1).max(250),
  summary: z.string().trim().min(1).max(4000),
  skills: z.array(SkillItemSchema).max(50),
  projectHighlights: z.array(z.string().trim().min(1).max(300)).max(15),
  targetRoles: z.array(NonEmptyLabelSchema).max(20),
  preferredLocations: z.array(NonEmptyLabelSchema).max(20),
  experienceYears: z.number().min(0).max(60),
  resumeReference: z.string().trim().min(1).max(200).optional(),
});
```

## 4. Regression Tests Added

Added [phase05-reliability-regression.test.tsx](file:///Users/abhijeethkar/Desktop/CareerDot/tests/unit/phase05-reliability-regression.test.tsx) (6 test cases covering all prioritized scenarios):

1. Obsolete execution claims blocked after schedule revision change, schedule deletion, workspace reset, backup import, and in-flight reset during `executeTaskOccurrence`.
2. `preparedDraft` isolation when editing draft mid-session, partial confirmation preserving unconfirmed baseline fields, and rejection of duplicate confirmation / invalid state transitions.
3. Active draft deletion preserving snapshots and `preparedDraft` for confirmation, plus `MAX_PROFILE_DRAFTS` (20) enforcement on `restoreSnapshotToDraft`.
4. Pending review consolidation preserving truthful `ExecutionLog`s, draftless scheduled review handling, and `MAX_MAINTENANCE_SESSIONS` (100) retention protecting active pending sessions.
5. `v1 -> v3` backup migration, `v3` round-trip cancelling `ready_for_review` sessions, and strict `isAllowedNaukriUrl` rejection of credentials, ports, untrusted paths, and redirect query params.
6. `ProfilesSection` UI verification: `Saved locally` / `Unsaved local edits` indicators, `Discard Unsaved Draft Changes?` dialog, and restore error feedback at max draft count.

## 5. Quality Gates & Manifest Verification

- `npm run lint` (`eslint . --max-warnings=0`): **passed** (0 errors, 0 warnings)
- `npm run format:check` (`prettier --check .`): **passed**
- `npm run typecheck` (`tsc --noEmit`): **passed**
- `npm run test` (`vitest run`): **passed** (21 test files, 101/101 tests passed)
- `npm run build` (`wxt build`): **passed** (`.output/chrome-mv3`, 592.89 kB)
- Playwright E2E: preserved as CI-only (`playwright.config.ts`), no additional browsers downloaded locally.
- Generated Manifest ([manifest.json](file:///Users/abhijeethkar/Desktop/CareerDot/.output/chrome-mv3/manifest.json)):
  - `manifest_version`: `3`
  - `minimum_chrome_version`: `"114"`
  - `permissions`: `["storage", "alarms", "notifications"]`
  - Zero `host_permissions`

## 6. Remaining Limitations

- **No Remote Verification**: CareerDot intentionally has zero host permissions on `naukri.com`; remote profile state and visibility metrics rely on explicit user confirmation and manual observation entry.
- **First-Time Partial Confirmation**: When no prior `naukri_confirmed` snapshot exists and a user confirms only a subset of fields (e.g., `headline` without `summary`), unconfirmed required text fields (`headline`/`summary`) use `'(Not yet confirmed on Naukri)'` as a schema-compliant placeholder rather than copying unconfirmed draft text.
- **Local E2E**: Browser-level Playwright E2E tests are configured for CI only per ADR-009.

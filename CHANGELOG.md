# Changelog

All notable changes to **CareerDot** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Phase 08 — Production Hardening & Comprehensive Quality Assurance

- Hardened background recovery (`entrypoints/background.ts`) so `PING`, `STORAGE_IMPORT_BACKUP`, and `STORAGE_RESET_WORKSPACE` bypass `ensureSchedulerReady()` when storage is corrupted or from an unsupported future schema version.
- Enforced bidirectional ownership between `ApplicationEvent.reminderTaskId` and `ScheduledTask.applicationId` / `applicationEventId` (`src/shared/storage/schemas.ts`, `src/shared/storage/controller.ts`), rejected `createReminder: true` on closed applications, and validated future timestamps on rescheduled active event reminders.
- Enforced the 100-task scheduler cap in `createScheduledTask` and `addApplicationEvent`, finalized stale `'running'` logs to `'uncertain'` on concurrent `scheduleRevision` changes (`src/features/scheduler/executor.ts`, `controller.ts`), and guarded `clearAllCareerDotAlarms()` against alarm API failures.
- Redacted unexpected non-`CareerDotStorageError` exception messages in `runtime.ts` and `entrypoints/background.ts`.
- Fixed `Dialog` focus restoration on close and added viewport-safe scrollable overflow (`src/shared/ui/Dialog.tsx`), added compact JSON export fallback (`DataPrivacySection.tsx`), surfaced `Track Application` and event action errors (`App.tsx`, `RadarSection.tsx`, `ApplicationsSection.tsx`), and added an explicit `Offer` closed-status consequence notice.
- Added Phase 08 storage stress, multi-version migration (`v1`–`v5`), scheduler reliability, cross-feature integration, and accessibility tests (`tests/unit/phase08-storage-migrations-stress.test.ts`, `tests/unit/phase08-hardening-integration.test.tsx`), reaching 133/133 passing tests across 29 files.
- Created `docs/PHASE_08_REVIEW.md` and `docs/MANUAL_ACCEPTANCE_TESTS.md`.

### Phase 07 — Application Tracker

- Bumped storage schema to `schemaVersion: 5` with safe `v4 -> v5` migration (`src/shared/storage/migrations.ts`) mapping legacy `saved`/`interviewing` statuses to `preparing`/`interview` and adding `recurrenceMode: 'once' | 'weekly'`, `runAt`, `applicationId`, and `applicationEventId` to `ScheduledTaskSchema`.
- Extended `StorageController` (`src/shared/storage/controller.ts`), `recurrence.ts`, `executor.ts`, and runtime messaging (`src/shared/messaging/runtime.ts`, `applicationClient.ts`) with full application CRUD, duplicate prevention, non-linear status transitions, timeline notes, one-time interview/follow-up reminders, and stale-claim verification.
- Built `ApplicationsSection` (`src/features/applications/ApplicationsSection.tsx`), derived statistics & formula-injection-safe CSV export (`stats.ts`), `useTrackerState` (`useTrackerState.ts`), `Track Application` integration in `RadarSection`, and actionable interview/follow-up surfacing in Today (`entrypoints/dashboard/App.tsx`) and Popup (`entrypoints/popup/App.tsx`).
- Added comprehensive Phase 07 engine, reminder, security, CSV, and UI tests (`tests/unit/applications-engine.test.ts`, `tests/unit/applications-ui.test.tsx`), reaching 120/120 passing tests across 26 files.

### Phase 06 — Job Radar & Deterministic Job Matching Engine

- Bumped storage schema to `schemaVersion: 4` with safe `v3 -> v4` migration (`src/shared/storage/migrations.ts`) and hardened `SafeHttpUrlSchema` against embedded URL credentials.
- Built pure Job Radar domain modules (`src/features/radar/`): skill/URL normalization & conservative pasted-JD extraction (`normalization.ts`), hard constraint `evaluateJobEligibility()` (`eligibility.ts`), deterministic weighted `evaluateJobMatch()` with eligibility-first ranking (`matching.ts`), canonical URL/source-ID/fingerprint duplicate detection (`duplicates.ts`), and verified search URL builders (`searchUrls.ts`).
- Extended `StorageController` (`src/shared/storage/controller.ts`) and runtime messaging (`src/shared/messaging/runtime.ts`, `radarClient.ts`) with saved search & job opportunity CRUD, batch JSON import, application-reference deletion protection, `RadarPreferences`, and `job_search` `SearchReviewSession` consolidation with stale-claim guards.
- Built compact `RadarSection` UI (`src/features/radar/RadarSection.tsx`, `useRadarState.ts`) with opportunity filtering/sorting, 5-category match breakdown, skill-gap display, duplicate warnings, lifecycle/availability tracking, saved search platform links, and active profile draft synchronization.
- Added comprehensive Phase 06 unit, integration, storage, scheduler, and UI tests (`tests/unit/radar-engine.test.ts`, `tests/unit/radar-ui.test.tsx`), reaching 111/111 passing tests across 23 files.

### Phase 05 — Naukri Profile Manager

- Bumped storage schema to `schemaVersion: 3` with safe `v2 -> v3` migration (`src/shared/storage/migrations.ts`) and multi-version backup upgrade support (`v1`/`v2` -> `v3`).
- Implemented multi-draft profile management (`max 20` drafts), truthful profile content editor with character counts and copy-to-clipboard actions, field-level snapshot diffing (`src/features/profile/diff.ts`), and local snapshot restoration (`src/features/profile/ProfilesSection.tsx`).
- Added user-assisted maintenance sessions (`ready_for_review`, `review_pending`, `changes_prepared`, `confirmed_complete`, `no_changes_required`, `cancelled`, `failed`) integrated with scheduled `profile_review` executions (`src/features/scheduler/executor.ts`), deduplicated by `executionKey`.
- Added optional manual visibility observations (`VisibilityObservation`) and allowlisted HTTPS Naukri navigation (`https://www.naukri.com/mnjuser/profile`) with zero additional manifest permissions.
- Added 7 new unit, integration, security, and UI tests (95/95 tests passing across 20 files).

### Phase 04 — Reliable Scheduler and Automation Engine

- Added `"alarms"` and `"notifications"` manifest permissions in `wxt.config.ts` (retaining `"storage"` and `minimum_chrome_version: "114"`).
- Bumped storage schema to `schemaVersion: 2` with safe `v1 -> v2` migration (`src/shared/storage/migrations.ts`), adding `job_search` task kind, per-task `notificationsEnabled`, `taskName`/`triggerSource`/`scheduledFor` on `ExecutionLog`, and a 500-entry `completedKeys` deduplication buffer.
- Implemented pure local recurrence calculator (`src/features/scheduler/recurrence.ts`), one-shot `chrome.alarms` reconciler (`src/features/scheduler/alarms.ts`), typed local reminder handlers (`src/features/scheduler/handlers.ts`), notification wrapper (`src/features/scheduler/notifications.ts`), and deadlock-free execution + grace-window recovery (`src/features/scheduler/executor.ts`).
- Wired `onInstalled`, `onStartup`, `alarms.onAlarm`, `notifications.onClicked`, and `SCHEDULER_*` runtime messages in `entrypoints/background.ts` and `src/shared/messaging/runtime.ts`.
- Built Scheduler management UI (`src/features/scheduler/SchedulerSection.tsx`), Activity history UI (`src/features/scheduler/ActivitySection.tsx`), and live Upcoming integration in Today (`entrypoints/dashboard/App.tsx`) and Popup (`entrypoints/popup/App.tsx`).
- Added 20 new unit, integration, reliability-regression, and UI tests (85/85 tests passing across 17 files) and updated CI E2E smoke test.
- Completed Phase 04 independent scheduler reliability review (`docs/PHASE_04_REVIEW.md`): added single-flight `ensureSchedulerReady()` SW wakeup, `eligibleAfter` + `scheduleRevision` historical/stale-alarm guards, `lastHandledOccurrenceAt` watermark, `workspaceEpoch` import/reset race protection, serialized alarm reconciliation, and `alarmSyncError` UI surfacing.

### Phase 03 — Storage and Persistence Engine

- Added `"storage"` manifest permission and `minimum_chrome_version: "114"` in `wxt.config.ts` with `TRUSTED_CONTEXTS` access restriction where supported.
- Implemented versioned Zod v4 schemas (`src/shared/storage/schemas.ts`) for `SchemaMeta`, `UserSettings`, `ProfileDraft`, `ProfileSnapshot`, `ScheduledTask`, `ExecutionLog`, `SavedSearch`, `JobOpportunity`, `ApplicationRecord`, and `CareerDotBackupV1`.
- Built thin `StorageAdapter` (`src/shared/storage/adapter.ts`), idempotent `initializeOrMigrateStorage` pipeline (`src/shared/storage/migrations.ts`), and serialized `StorageController` (`src/shared/storage/controller.ts`) with FIFO retention caps (`ExecutionLog <= 200`, `ProfileSnapshot <= 50`).
- Added Zod-validated runtime storage message contracts (`src/shared/messaging/runtime.ts`, `storageClient.ts`) with fail-closed sender ID and extension-page URL verification.
- Migrated `careerdot.theme.v1` `localStorage` preference into `chrome.storage.local` and added `browser.storage.onChanged` synchronization across Popup and Dashboard (`src/shared/theme/ThemeProvider.tsx`).
- Built Settings `Data & Privacy` UI (`src/features/settings/DataPrivacySection.tsx`) with actual `getBytesInUse()` storage usage, JSON backup export, validated previewed import, and workspace reset with export-first option.
- Added 37 new unit, integration, security, reliability-regression, and component tests (63/63 tests passing across 12 files) and updated CI E2E smoke test.
- Completed Phase 03 independent reliability review (`docs/PHASE_03_REVIEW.md`): fixed background-before-UI legacy theme migration ordering (`legacyThemeChecked`), enforced `WorkspaceDataSchema` referential integrity and unique IDs/weekdays, disabled imported automation/integrations on restore, tightened `STORAGE_*` sender path checks, and removed production `getBytesInUse()` fallback.

### Phase 02.1 — Premium Product Design Revision

- Designed original **Polar Orbit** geometric SVG brand mark (`src/shared/ui/BrandMark.tsx`) and generated anti-aliased `16`, `32`, `48`, and `128` px PNG icons (`public/icons/`).
- Replaced conventional blue palette with warm-neutral ivory/charcoal/taupe tokens (`#FAF9F6`/`#20201E`/`#78664F` light; `#141414`/`#F3F1ED`/`#B6A48A` dark) and monochromatic primary actions.
- Rebuilt Popup (`360px`) and Dashboard (`228px` grouped sidebar) around job-seeker workflows (`Upcoming`, `Today`, `Career Organization`) and moved technical diagnostics into `Settings > Diagnostics`.

### Phase 02 — Design System and Interface Implementation

- Applied Phase 01 review fixes: fail-closed `sender.id` validation in `entrypoints/background.ts`, structured error handling in `sendPing()`, CI workflow permissions/timeouts and `--with-deps chromium`, and preserved Phase 01 Git checkpoint (`b9c40c1`).
- Implemented semantic CSS design tokens (`src/assets/main.css`) with Light, Dark, and System theme support (`src/shared/theme/`) and `prefers-reduced-motion` support.
- Built 14 accessible shared UI primitives (`src/shared/ui/`): `Button`, `IconButton`, `Input`, `Select`, `Checkbox`, `Switch`, `StatusIndicator`, `Tooltip`, `Dialog`, `EmptyState`, `LoadingState`, `ErrorState`, `PageHeader`, `NavigationItem`.
- Implemented compact 380px Popup (`entrypoints/popup/App.tsx`) with workspace status, empty schedule state, quick-access deep links, theme toggle, and privacy footer.
- Implemented responsive 7-section Dashboard (`entrypoints/dashboard/App.tsx`): Overview, Job Radar, Profiles, Scheduler, Applications, Activity, and Settings with `?section=` URL deep-linking.
- Refined visual direction to a macOS-inspired native productivity utility (`docs/DESIGN_SYSTEM.md`), adding `SegmentedControl`, compact top toolbar, grouped list sections, `Today` label for Overview, and `360px` menu-bar-style Popup.
- Added unit and component tests (26 tests total across 6 files) and updated CI E2E smoke test.

### Phase 01 — Project Foundation and Testing Infrastructure

- Scaffolded WXT (`0.21.5`) Manifest V3 extension with React (`19.3.1`), strict TypeScript (`5.9.3`), and Tailwind CSS v4 (`@tailwindcss/vite`).
- Configured ESLint (`10.16.0` + `typescript-eslint` + `eslint-plugin-react-hooks`), Prettier (`3.10.1`), Vitest (`5.1.2` + `WxtVitest` + React Testing Library), and Playwright (`1.65.1`).
- Added minimal MV3 service worker (`entrypoints/background.ts`), Foundation UI Popup (`entrypoints/popup/`) and Dashboard (`entrypoints/dashboard/`), Zod-validated `PING`/`PONG` messaging (`src/shared/messaging/ping.ts`), and `16`/`48`/`128` PNG icons (`public/icons/`).
- Added unit/component tests (`tests/unit/`), Playwright extension smoke test (`tests/e2e/extension.spec.ts`), and GitHub Actions CI workflow (`.github/workflows/ci.yml`).
- Documented CI-only Playwright browser policy and local Google Chrome manual verification (ADR-009).
- Committed `package-lock.json` and verified `npm ci` + full check suite.

### Phase 00 — Product Planning and Architecture

- Added product requirements (`docs/PRODUCT.md`).
- Added MV3 system architecture, data model, and message contracts (`docs/ARCHITECTURE.md`).
- Added design system specification for Popup and Dashboard (`docs/DESIGN_SYSTEM.md`).
- Added security, privacy, and least-privilege permission strategy (`docs/SECURITY.md`).
- Added phased development plan and risk register (`docs/DEVELOPMENT_PLAN.md`).
- Added test strategy and quality gates (`docs/TEST_PLAN.md`).
- Added architecture decision records (`docs/DECISIONS.md`).
- Added progress tracker (`docs/PROGRESS.md`) and updated `README.md`.

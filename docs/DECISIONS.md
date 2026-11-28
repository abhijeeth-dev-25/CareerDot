# CareerDot — Architecture Decision Records (ADRs)

## ADR-001: WXT + Manifest V3 + React + Tailwind CSS v4

- **Status**: Accepted
- **Context**: Need a modern, type-safe Chrome MV3 extension framework with Vite HMR, automatic manifest generation, and first-class Vitest/Playwright support.
- **Decision**: Use **WXT** (`0.21.x`) with `@wxt-dev/module-react`, **React** (`19.x`), and **Tailwind CSS v4** (`@tailwindcss/vite`).
- **Consequences**: No manual `manifest.json` maintenance; WXT's `wxt/testing/vitest-plugin` provides `fakeBrowser` out of the box.

## ADR-002: Pin TypeScript to `5.x` (`<6.1.0`)

- **Status**: Accepted
- **Context**: Registry check on 2026-11-27 showed `typescript@7.0.2` is latest on npm, while `typescript-eslint@8.74.0` declares `peerDependencies: { typescript: '>=4.8.4 <6.1.0' }` and `wxt@0.21.5` requires `typescript >=5.4`.
- **Decision**: Pin `typescript` to a stable `5.x` release (e.g., `~5.8.3` / `<6.1.0`) in Phase 01 so ESLint, WXT, and `tsc` remain 100% compatible without `--legacy-peer-deps`.
- **Consequences**: Smooth, deterministic installs and strict type-checking. Can upgrade once `typescript-eslint` supports TS 7.

## ADR-003: `chrome.storage.local` (10 MB Quota) with Bounded Collections & Trusted Contexts

- **Status**: Accepted (Updated in Phase 00 Review)
- **Context**: All data must remain local. On Chrome 114+, `chrome.storage.local` provides a **10 MB** quota and works identically in MV3 service workers and extension pages.
- **Decision**: Use `chrome.storage.local` (not `sync` and not IndexedDB) with a versioned schema (`schemaVersion: 1`), record-size validation, bounded history arrays (`ExecutionLog <= 200`, `ProfileSnapshot <= 50`), `getBytesInUse()` monitoring, quota-error handling, and `TRUSTED_CONTEXTS` access restriction where supported. Do **not** request `unlimitedStorage`.
- **Consequences**: Single-call batch reads/writes (not formal multi-operation database transactions), easy JSON export/import, and safe operation within the 10 MB quota.

## ADR-004: `chrome.alarms` + Persisted State for MV3 Scheduling (Phase 04)

- **Status**: Accepted (Updated in Phase 00 Review)
- **Context**: MV3 service workers terminate after ~30 seconds of inactivity, cancelling `setTimeout`/`setInterval`.
- **Decision**: Implement in Phase 04 (not Phase 01). Store all `ScheduleRule` and `ExecutionLog` state with explicit task states (`pending`, `running`, `succeeded`, `failed`, `missed`, `uncertain`) in `chrome.storage.local`, schedule wakeups exclusively via `chrome.alarms`, register listeners synchronously at the top level of `entrypoints/background.ts`, serialize execution per schedule, and use deterministic `executionKey` values with startup reconciliation and stale-running-task recovery. Never blindly retry uncertain third-party actions and do not promise exactly-once execution for external side effects.
- **Consequences**: Resilient to browser restarts and SW termination while avoiding unsafe duplicate side effects.

## ADR-005: Incremental Least-Privilege Permissions

- **Status**: Accepted (Updated in Phase 00 Review)
- **Context**: Requesting permissions before they are needed increases blast radius and Chrome Web Store review friction.
- **Decision**: Add permissions incrementally per phase: `[]` in Phase 01, `storage` in Phase 03, `alarms` + `notifications` in Phase 04, and `optional_host_permissions` preferring exact HTTPS origins (e.g., `https://www.naukri.com/*`) in Phase 05. Never add `tabs`, `scripting`, `cookies`, or `<all_urls>` without a documented feature requirement.
- **Consequences**: Minimal manifest footprint at every stage; graceful fallback to manual workflows if optional permission is denied.

## ADR-006: Deterministic Explainable Rule-Based Matching

- **Status**: Accepted
- **Context**: Runtime AI/LLMs are prohibited. Users still need useful job filtering and ranking.
- **Decision**: Implement a pure TypeScript rule-based scoring engine (`0–100`) using weighted criteria (required skills, preferred skills, experience fit, location/work-mode fit, exclusions) that outputs a human-readable `MatchExplanation`.
- **Consequences**: Zero external calls, instant evaluation, 100% deterministic and testable.

## ADR-007: Zod v4 Runtime Validation at All Boundaries

- **Status**: Accepted
- **Context**: External page DOM, imported files, stored data, and inter-context messages are untrusted.
- **Decision**: Use **Zod** (`4.x`) schemas to validate every storage read/migration, runtime message, and JSON/CSV import.
- **Consequences**: Strong runtime safety and single source of truth for TypeScript types (`z.infer`).

## ADR-008: Scope Control & Dependency Discipline

- **Status**: Accepted
- **Context**: Over-engineering slows delivery and increases maintenance and bundle size in an extension.
- **Decision**: Avoid unnecessary abstractions and dependencies (no Redux, external UI component libraries, complex event buses, monorepo tooling, custom DI frameworks, or backend infrastructure). Verify `engines` and `peerDependencies` for every package, never use `--force` or `--legacy-peer-deps`, and commit `package-lock.json` verified via `npm ci`.
- **Consequences**: Lean, predictable, reproducible builds.

## ADR-009: CI-Only Playwright Browser Downloads & Local Google Chrome Verification

- **Status**: Accepted (Phase 01 Correction)
- **Context**: Downloading Playwright's bundled Chromium (~597 MB) locally consumes significant disk space when Google Chrome is already installed on the developer machine.
- **Decision**: Retain `@playwright/test` and `tests/e2e/` for **GitHub Actions CI** execution. Never download additional Playwright browsers locally without explicit user approval; use the existing local **Google Chrome** installation for manual unpacked-extension verification.
- **Consequences**: Zero local Playwright browser cache footprint; automated E2E coverage preserved in CI.

## ADR-010: Warm-Neutral Brand Identity & Monochromatic Primary Actions (Phase 02.1)

- **Status**: Accepted (Phase 02.1 Redesign)
- **Context**: Generic blue-accent UI, developer-facing health/phase panels, and an initial-letter badge made Phase 02 feel like a developer config panel rather than a calm career productivity utility.
- **Decision**: Adopt the geometric **Polar Orbit** SVG/PNG brand mark (`16`, `32`, `48`, `128` px), a warm-neutral ivory/charcoal/taupe palette (`#FAF9F6`/`#20201E`/`#78664F` light; `#141414`/`#F3F1ED`/`#B6A48A` dark), monochromatic primary buttons, user-centered `Today` and `Upcoming` sections, and move technical service-worker diagnostics into `Settings > Diagnostics`.
- **Consequences**: Distinct, restrained native-utility aesthetic with WCAG 2.2 AA contrast and zero developer jargon in primary workflows.

## ADR-011: Serialized Background StorageController & Chrome 114+ Baseline (Phase 03)

- **Status**: Accepted
- **Context**: `chrome.storage.local` does not provide multi-key database transactions, and concurrent read-modify-write requests from Popup and Dashboard could cause lost updates. Additionally, `10 MB` local storage quota and `setAccessLevel('TRUSTED_CONTEXTS')` require modern Chrome.
- **Decision**: Set `minimum_chrome_version: "114"` in the manifest, route all storage mutations through `StorageController` in the background service worker using a serialized async write queue (`enqueueWrite`) that reads fresh state from `chrome.storage.local` on every step, and synchronize UI contexts via `browser.storage.onChanged`.
- **Consequences**: Prevents lost updates across Popup and Dashboard without keeping critical state in service-worker memory or introducing external database abstractions.

## ADR-012: One-Shot Local Alarms & Lock-Free Notification Delivery (Phase 04)

- **Status**: Accepted
- **Context**: Fixed 24-hour `chrome.alarms` `periodInMinutes` intervals drift across DST transitions, weekday masks, and device sleep, and holding the storage mutation lock during `chrome.notifications.create` risks deadlocks or blocking concurrent UI edits.
- **Decision**: Compute each enabled task's next local occurrence via pure `computeNextOccurrence()` and schedule a one-shot `chrome.alarms.create(name, { when })` alarm, re-reconciling on every alarm fire, task edit, startup, import, and reset. Split execution into `claimTaskExecution` (locked) -> `TASK_HANDLERS` + `sendReminderNotification` (unlocked) -> `completeTaskExecution` (locked with `createdAt` reset/import guard), and store `completedKeys` (max 500) separately from the 200-entry UI `logs`.
- **Consequences**: DST-aware local scheduling, zero nested queue deadlocks, and duplicate prevention even after `ExecutionLog` FIFO pruning.

## ADR-013: User-Assisted Naukri Profile Manager Without Host Permissions (Phase 05)

- **Status**: Accepted
- **Official Sources**:
  - Naukri.com Terms and Conditions (Info Edge (India) Ltd.): `https://www.naukri.com/termsconditions`
  - Naukri.com Privacy Policy (Info Edge (India) Ltd.): `https://www.naukri.com/privacypolicy`
  - Naukri.com User Profile Destination: `https://www.naukri.com/mnjuser/profile`
- **Permission Assessment**:
  - **Explicitly Prohibited**: Automated scraping, crawling, or data extraction via spiders, crawlers, robots, scrapers, or HTML parsers; bypassing technological access controls (`robots.txt`, CAPTCHAs, rate-limiting, IP blocks); interfering with site infrastructure or imposing disproportionate load; framing/mirroring; and unauthorized access to systems or accounts.
  - **Unverified Authorization**: Unattended or programmatic profile updates via third-party browser extensions (even within an authenticated user session) or undocumented/private Naukri endpoints without explicit written authorization or an official partner/OAuth API from Info Edge (India) Ltd.
- **Decision**: Implement a user-assisted local Profile Manager (`schemaVersion: 3`) with multiple named drafts, frozen session `preparedDraft` snapshots, field-level diffing, copy-to-clipboard actions, strict allowlisted HTTPS navigation (`https://www.naukri.com/mnjuser/profile` rejecting credentials, unexpected ports, and redirect parameters), explicit user confirmation of actual updated fields, consolidated `profile_review` maintenance sessions, and optional manual visibility observations—requiring zero host permissions. Never implement anti-bot evasion or unattended remote profile updates unless an official authorized integration method is established.
- **Consequences**: Zero extension permission expansion, full ToS compliance, and honest separation between local drafts and user-confirmed Naukri updates.

## ADR-014: Local Deterministic Job Radar Without Automated Scraping (Phase 06)

- **Status**: Accepted
- **Official Sources**:
  - Naukri Terms & Conditions (`https://www.naukri.com/termsconditions`), LinkedIn User Agreement (`https://www.linkedin.com/legal/user-agreement`), Wellfound Terms (`https://wellfound.com/terms`), Indeed Legal (`https://www.indeed.com/legal`).
- **Context**: All major job platforms prohibit automated scraping, crawling, or bypassing technical barriers, and offer no free public unauthenticated job-seeker search APIs (Indeed's legacy public search API is deprecated).
- **Decision**: Upgrade storage schema to `schemaVersion: 4` (`v3 -> v4` migration), keep `permissions: ["storage", "alarms", "notifications"]` with zero host permissions, separate hard `EligibilityEvaluation` (`eligible`, `ineligible`, `review_required`) from deterministic `evaluateJobMatch()` (`40%` skills, `25%` role, `15%` experience, `10%` location, `10%` employment type), prevent substring false positives via exact alias normalization, detect duplicates via source ID / canonical URL / fingerprint, and integrate `job_search` reminders via consolidated `SearchReviewSession` records.
- **Consequences**: Full platform ToS compliance, zero external servers or runtime AI, explainable fresher/internship-aware ranking, and safe protection of application-referenced jobs.

## ADR-015: Local Application Tracker & One-Time Event Reminders (Phase 07)

- **Status**: Accepted
- **Context**: Job seekers need to track applications, interviews, follow-ups, and timelines without duplicating full job descriptions, auto-submitting applications, or relying on repeating alarms that keep firing after a one-time event.
- **Decision**: Upgrade storage schema to `schemaVersion: 5` (`v4 -> v5` migration mapping legacy `saved`/`interviewing` to `preparing`/`interview`), extend `ScheduledTaskSchema` with `recurrenceMode: 'once' | 'weekly'`, `runAt`, `applicationId`, and `applicationEventId` (auto-disabling on completion and verifying application/event state before firing), derive statistics purely from persisted records (`preparing` excluded from `submitted`), and provide formula-injection-safe CSV export via native `Blob` download.
- **Consequences**: Zero new manifest permissions, atomic application-and-reminder lifecycle management, and clean separation between local preparation and user-confirmed submissions.

# Phase 07 Independent Application Tracker Reliability Review

## Review Scope & Verdict

**Status:** Reliability hardening complete; awaiting Phase 07 final review sign-off before Phase 08.

This review examined the Phase 07 Application Tracker implementation across:

1. **Application submission semantics** (`ApplicationRecordSchema`, storage mutations, `computeApplicationStats()`)
2. **One-time reminder lifecycle** (`recurrence.ts`, `executor.ts`, `alarms.ts`, recovery plan, and application reminder mutations)
3. **Application–event–reminder integrity** (`StorageController`, `WorkspaceDataSchema`, concurrent creation, deletion, closing, and workspace reset)
4. **Derived statistics & CSV export safety** (`stats.ts`, `sanitizeCsvCell()`, formula injection & Unicode handling)
5. **Permissions & manifest verification** (`.output/chrome-mv3/manifest.json`)

---

## Confirmed Defects & Implemented Fixes

### 1. Submission Semantics (`Preparing -> Withdrawn` / `Rejected` & Status Reversion)

- **Defect:**
  - `computeApplicationStats()` previously treated any status other than `preparing` as submitted, causing `Preparing -> Withdrawn` or `Preparing -> Rejected` (never submitted) to inflate `submitted` counts.
  - `createApplication()` / `updateApplication()` auto-populated `appliedAt` on transitions away from `preparing` even when transitioning directly to `withdrawn` or `rejected`, and reverting an application back to `preparing` preserved stale `appliedAt` values via `...existing` object spread.
- **Fixes:**
  - [`src/features/applications/stats.ts`](../src/features/applications/stats.ts): Added `SUBMITTED_APPLICATION_STATUSES` (`applied`, `assessment`, `interview`, `offer`) and updated `computeApplicationStats()` so `submitted` counts an application only when `app.appliedAt !== undefined || SUBMITTED_APPLICATION_STATUSES.has(app.status)`.
  - [`src/shared/storage/controller.ts`](../src/shared/storage/controller.ts): Updated `createApplication()` and `updateApplication()` so `appliedAt` is auto-set only for `SUBMITTED_APPLICATION_STATUSES` (not `withdrawn`/`rejected` from `preparing`). When reverting to `preparing` without an explicit `input.appliedAt`, `appliedAt` is cleared by destructuring `{ appliedAt: prevAppliedAt, ...existingWithoutAppliedAt } = existing`.

### 2. One-Time Reminder Lifecycle & Recovery

- **Defect:**
  - One-time (`recurrenceMode: 'once'`) reminders marked `'missed'` or `'uncertain'` during recovery could remain with `enabled: true`.
  - Adding an application event with `createReminder: true` accepted past timestamps (`runAtDate.getTime() <= now.getTime()`), creating immediately stale or misfired reminders.
  - Closing an application (`offer`, `rejected`, `withdrawn`) left `'upcoming'` events and linked `ScheduledTask` reminders active, and `verifyApplicationReminderClaim()` did not reject reminders for closed applications.
- **Fixes:**
  - [`src/shared/storage/controller.ts`](../src/shared/storage/controller.ts):
    - Updated `applyRecoveryPlan()` so one-time (`recurrenceMode: 'once'`) reminders marked `'missed'` or `'uncertain'` also set `enabled: false`.
    - Updated `addApplicationEvent()` to reject past reminder timestamps (`runAtDate.getTime() <= now.getTime()`) when `createReminder: true`, while still allowing past event logging without reminders (`createReminder: false`).
    - Updated `updateApplication()` so closing an application (`CLOSED_APPLICATION_STATUSES`: `offer`, `rejected`, `withdrawn`) cancels `'upcoming'` events and disables linked `ScheduledTask` reminders (`enabled: false`, `scheduleRevision + 1`).
    - Updated `verifyApplicationReminderClaim()` to reject reminders belonging to closed applications.
  - [`src/shared/messaging/runtime.ts`](../src/shared/messaging/runtime.ts): Updated the `APPLICATION_UPDATE` handler to call `reconcileAndSyncAlarms(controller, now)` when closing an application (`offer`, `rejected`, `withdrawn`).

### 3. Application–Event–Reminder Schema Integrity

- **Defect:** `WorkspaceDataSchema` did not validate that `ScheduledTask.applicationId` and `ScheduledTask.applicationEventId` reference existing `ApplicationRecord` and `ApplicationEvent` entries, leaving imported backups or mutated payloads vulnerable to orphaned reminders.
- **Fix:**
  - [`src/shared/storage/schemas.ts`](../src/shared/storage/schemas.ts): Extended `WorkspaceDataSchema.superRefine` to reject `ScheduledTask` records whose `applicationId` or `applicationEventId` references missing applications or events.

### 4. CSV Formula Injection Hardening

- **Defect:** `sanitizeCsvCell()` checked only unpadded leading formula characters, allowing leading whitespace before `=`, `+`, `-`, `@`, `\t`, or `\r` to bypass neutralization in spreadsheet applications.
- **Fix:**
  - [`src/features/applications/stats.ts`](../src/features/applications/stats.ts): Hardened `sanitizeCsvCell()` regex to `/^[\s]*[=+\-@\t\r]/` so leading whitespace before formula prefixes is neutralized cleanly while preserving Unicode text.

---

## Regression Tests Added

Added [`tests/unit/phase07-reliability-regression.test.ts`](../tests/unit/phase07-reliability-regression.test.ts) covering:

- Submission semantics (`Preparing -> Applied`, `Preparing -> Withdrawn`, `Preparing -> Rejected`, manual `appliedAt` recording, status correction/reversion to `preparing`, and reopening)
- Concurrent duplicate application prevention
- Past reminder rejection when `createReminder: true` vs. past event logging when `createReminder: false`
- One-time reminder lifecycle across notification delivery failures, missed/uncertain recovery, and closed-application auto-disabling
- In-flight workspace reset rejection for reminder claims
- CSV formula injection neutralization with leading whitespace (`" =CMD()"`, `" +1+1"`, etc.) and Unicode preservation
- `WorkspaceDataSchema` rejection of orphaned `ScheduledTask` references (`applicationId` / `applicationEventId`)

---

## Quality Gates & Manifest Verification

All quality gates were executed after the final source and test edits:

| Gate                    | Command                | Result                                               |
| ----------------------- | ---------------------- | ---------------------------------------------------- |
| Lint                    | `npm run lint`         | Passed (0 errors, 0 warnings)                        |
| Format Check            | `npm run format:check` | Passed                                               |
| Typecheck               | `npm run typecheck`    | Passed (`tsc --noEmit`)                              |
| Unit & Regression Tests | `npm run test`         | Passed (`27` test files, `124/124` tests in `5.67s`) |
| Production Build        | `npm run build`        | Passed (`714.52 kB` total in `.output/chrome-mv3`)   |

Built manifest permissions in `.output/chrome-mv3/manifest.json` remain strictly:

- `["storage", "alarms", "notifications"]` (zero host permissions, no `tabs`, `scripting`, `downloads`, or `unlimitedStorage`).

---

## Remaining Limitations & Notes

- **Manual Chrome & CI Verification:** Live Chrome extension runtime verification (notifications, alarm firing across browser restarts, popup/dashboard UI smoke checks) and CI Playwright execution remain outside local unit-test execution (no additional local browsers downloaded).
- **Phase Boundary:** Review completes Phase 07 reliability hardening only; Phase 08 remains gated on explicit approval.

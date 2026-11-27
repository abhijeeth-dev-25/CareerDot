# CareerDot — Phase 04 Independent Scheduler Reliability Review

## Review Scope

Focused independent reliability review of the Phase 04 Scheduler & Automation Engine covering service worker wakeup lifecycle, historical occurrence eligibility, stale alarm protection, duplicate execution & pruned history, import/reset race conditions, notification semantics, local recurrence/DST edge cases, alarm failure recovery, and backup consistency.

## Confirmed Defects & Fixes Applied

### 1. Service Worker Wakeup Lifecycle (`entrypoints/background.ts`, `src/features/scheduler/executor.ts`)

- **Defect**: `recoverAndReconcileScheduler()` was only invoked in `onInstalled` and `onStartup`. If Chrome terminated the SW after 30s of inactivity and woke it later for `onAlarm` or `onMessage`, startup recovery would not run, and concurrent wakeup events had no single-flight coordinator.
- **Fix**: Added single-flight `ensureSchedulerReady()` per SW instance in `executor.ts`, invoked before `onInstalled`, `onStartup`, `alarms.onAlarm`, and `runtime.onMessage` in `entrypoints/background.ts`. Added `treatRunningAsStale` + `staleThresholdMs` (2 min) in `applyRecoveryPlan()` so active in-flight executions are never clobbered by concurrent in-process recovery.

### 2. Historical Occurrence Eligibility (`src/shared/storage/schemas.ts`, `src/shared/storage/controller.ts`)

- **Defect**: Creating or editing a daily schedule after its configured time had already passed within the 60-minute grace window caused `applyRecoveryPlan()` to immediately fire a recovery run for an occurrence that predated schedule creation/edit/enablement.
- **Fix**: Added `eligibleAfter` and `scheduleRevision` on `ScheduledTaskSchema`. `createScheduledTask`, `updateScheduledTask`, and `toggleScheduledTask(..., true)` advance `eligibleAfter = now` and `scheduleRevision`. `applyRecoveryPlan()` and `claimTaskExecution()` ignore occurrences earlier than `eligibleAfter`.

### 3. Stale Alarm Protection & Reconciliation Ordering (`src/shared/storage/controller.ts`, `src/features/scheduler/alarms.ts`)

- **Defect**: An already-queued Chrome alarm from before a schedule edit could still execute an obsolete `timeOfDay` or `weekdays` occurrence, and concurrent `reconcileAlarms` calls were unserialized.
- **Fix**: `claimTaskExecution()` validates `scheduledFor` against `eligibleAfter`, `weekdays`, and `timeOfDay` (including DST spring-forward shifts) and rejects mismatches as `'stale_occurrence'`. `reconcileAlarms` and `clearAllCareerDotAlarms` are serialized via `enqueueAlarmOp`.

### 4. Pruned History Duplicate Prevention (`src/shared/storage/schemas.ts`, `src/shared/storage/controller.ts`)

- **Defect**: If `completedKeys` (max 500) and `logs` (max 200) pruned older entries, an old occurrence could become eligible again.
- **Fix**: Added persistent per-task `lastHandledOccurrenceAt` watermark on `ScheduledTaskSchema`, updated on claim and missed-run marking, and checked in both `claimTaskExecution()` and `applyRecoveryPlan()`.

### 5. Import & Reset Race Conditions (`src/shared/storage/schemas.ts`, `src/shared/storage/controller.ts`)

- **Defect**: Checking only `task.createdAt` in `completeTaskExecution()` could allow an in-flight run to write into a workspace replaced by re-importing the exact same backup.
- **Fix**: Added `workspaceEpoch` on `SchemaMetaSchema`, regenerated on `createDefaultMeta`, `importBackup`, and `resetWorkspace`. `completeTaskExecution()` verifies both `workspaceEpoch` and `scheduleRevision` before committing.

### 6. Alarm Registration Failure Visibility (`src/features/scheduler/alarms.ts`, `src/features/scheduler/executor.ts`, `src/features/scheduler/SchedulerSection.tsx`)

- **Defect**: `browser.alarms.create` / `getAll` failures were not persisted to task state, leaving the UI showing a schedule as active with no error indication.
- **Fix**: Added `alarmSyncError` on `ScheduledTaskSchema`, updated via `reconcileAndSyncAlarms()`, and surfaced in `SchedulerSection.tsx` with a danger `StatusIndicator`.

## Source Files Reviewed

- `src/features/scheduler/recurrence.ts`
- `src/features/scheduler/alarms.ts`
- `src/features/scheduler/executor.ts`
- `src/features/scheduler/handlers.ts`
- `src/features/scheduler/notifications.ts`
- `entrypoints/background.ts`
- `tests/unit/phase04-reliability-regression.test.tsx`

## Verification Results

- `npm run lint`: 0 errors, 0 warnings
- `npm run format:check`: passed
- `npm run typecheck`: passed
- `npm run test`: 17 files, 85/85 tests passed
- `npm run build`: passed

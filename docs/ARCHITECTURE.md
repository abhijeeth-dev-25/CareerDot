# CareerDot — System Architecture

## 1. Architectural Principles

- **Feature-based modular structure**: Domain modules own their types, schemas, business logic, and UI components.
- **Strict layer separation**:
  1. **UI Layer** (`entrypoints/popup`, `entrypoints/dashboard`, `src/features/*/components`): Pure presentation and user interaction; communicates with background via typed message contracts or validated storage reads.
  2. **Application / Service Layer** (`src/features/*/services`): Orchestrates use cases, enforces invariants, and coordinates repositories.
  3. **Domain Layer** (`src/features/*/domain`): Pure TypeScript functions (matching engine, duplicate detector, schedule calculator, headline formatter)—zero browser API dependencies, 100% unit-testable.
  4. **Validation Layer** (`src/shared/validation`, `src/features/*/schemas`): Zod v4 schemas for all storage entities, runtime messages, and imports.
  5. **Infrastructure / Browser Layer** (`src/shared/storage`, `src/shared/messaging`, `src/shared/alarms`, `src/platform/*`): Wraps `chrome.storage`, `chrome.alarms`, `chrome.notifications`, `chrome.tabs`, and platform DOM adapters.

## 2. Proposed Repository Layout

```text
CareerDot/
├── docs/                       # Product, architecture, design, security, QA docs
├── entrypoints/
│   ├── background.ts           # MV3 Service Worker (top-level listeners only)
│   ├── popup/                  # Compact Chrome Popup React app
│   └── dashboard/              # Full-tab Dashboard React app
├── src/
│   ├── features/
│   │   ├── profile/            # Profile Manager (Naukri review, drafts, history)
│   │   ├── radar/              # Job Radar (searches, capture, matching, dedupe)
│   │   ├── scheduler/          # Scheduler (alarms, recovery, history)
│   │   ├── tracker/            # Application Tracker (statuses, follow-ups, stats)
│   │   └── settings/           # Theme, permissions, export/import, reset
│   ├── platform/
│   │   ├── adapters.ts         # PlatformAdapter interface
│   │   └── naukri/             # Naukri DOM parser (read-only, user-triggered)
│   └── shared/
│       ├── errors/             # CareerDotError hierarchy (Phase 03+)
│       ├── messaging/          # Zod-validated runtime message bus (fail-closed sender check)
│       ├── navigation/         # DashboardSection enum, URL deep-linking (?section=)
│       ├── storage/            # Versioned storage repository & migrations (Phase 03)
│       ├── theme/              # ThemePreference resolution, ThemeProvider
│       ├── ui/                 # Shared accessible design system primitives
│       └── utils/              # Date, URL canonicalization, hashing (Phase 03+)
├── tests/
│   ├── unit/                   # Vitest unit & component tests
│   └── e2e/                    # Playwright extension E2E tests
├── public/icons/               # Real 16x16, 48x48, 128x128 PNG icons
└── wxt.config.ts               # WXT + MV3 + Tailwind v4 configuration
```

## 3. Manifest V3 Service Worker & Scheduler Architecture (Phase 04 Target)

Chrome MV3 service workers terminate after ~30 seconds of inactivity. CareerDot is designed for **zero reliance on in-memory state**:

- **Top-level listener registration**: `chrome.runtime.onInstalled`, `chrome.runtime.onStartup`, `chrome.alarms.onAlarm`, `chrome.runtime.onMessage`, and `chrome.notifications.onClicked` are registered synchronously at module evaluation time in `entrypoints/background.ts`.
- **No `setTimeout`/`setInterval` for scheduling**: All scheduled reminders use one-shot `chrome.alarms` (`careerd:task:${taskId}`) computed via `computeNextOccurrence` (`src/features/scheduler/recurrence.ts`) and backed by `ScheduledTask` records in `chrome.storage.local` (schema v2).
- **Deadlock-free execution & duplicate prevention**: `executeTaskOccurrence` (`src/features/scheduler/executor.ts`) claims an occurrence inside `StorageController` (writing `'running'` before releasing the lock), runs `TASK_HANDLERS[task.kind]` + `sendReminderNotification` outside the storage lock, and completes inside a second `StorageController` lock that guards against in-flight resets/imports via `task.createdAt`. Duplicate prevention uses both `ExecutionLog` and a bounded `completedKeys` ring buffer (`MAX_COMPLETED_EXECUTION_KEYS = 500`) so pruning the 200-entry UI history never causes duplicate runs.
- **Startup reconciliation & grace-window recovery**: `recoverAndReconcileScheduler` transitions stale `'running'` logs to `'uncertain'`, recovers at most one missed occurrence within `graceWindowMinutes` (default 60 min), marks older missed occurrences as `'missed'`, and reconciles `chrome.alarms` while preserving unrelated alarms.

## 4. Typed Message Contracts

All communication between Popup, Dashboard, Content Scripts, and Background Service Worker uses a discriminated union validated with Zod at the receiver boundary:

```typescript
// Conceptual contract (implemented in Phase 01/03)
type RuntimeRequest =
  | { type: 'PING' }
  | { type: 'SCHEDULER_SYNC' }
  | { type: 'SCHEDULER_RUN_NOW'; payload: { scheduleId: string } }
  | { type: 'RADAR_CAPTURE_ACTIVE_TAB' }
  | { type: 'DATA_EXPORT' }
  | { type: 'DATA_IMPORT'; payload: { rawJson: string } };
```

- Every handler returns `Result<T, SerializedError>` (`{ ok: true, data }` | `{ ok: false, error }`).
- Async `onMessage` listeners return `true` (or use WXT's promise-aware listener pattern) cleanly and catch all exceptions so the message channel never hangs.

## 5. Data Model & Storage Schema (v1)

All state is stored in `chrome.storage.local` under a versioned root key or namespaced keys with a `schemaVersion: 1` manifest:

| Entity          | Key / Collection    | Purpose                                                                                                                                                                              |
| :-------------- | :------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SchemaMeta`    | `careerd_meta`      | `schemaVersion`, `installedAt`, `lastMigratedAt`                                                                                                                                     |
| `AppSettings`   | `careerd_settings`  | Theme (`light`/`dark`/`system`), grace window, notification prefs, verified platform flags                                                                                           |
| `ProfileData`   | `careerd_profile`   | Multiple named `ProfileDraft[]` (`max 20`), `activeDraftId`, `ProfileSnapshot[]` (`max 50`), `MaintenanceSession[]`, manual `VisibilityObservation[]`, `lastConfirmedRemoteUpdateAt` |
| `RadarData`     | `careerd_radar`     | `SavedSearch[]` (`max 100`), `JobOpportunity[]` (`max 500` with canonical URL & fingerprint), `SearchReviewSession[]` (`max 100`), optional `RadarPreferences`                       |
| `SchedulerData` | `careerd_scheduler` | `ScheduleRule[]`, `ExecutionLog[]` (bounded, e.g. last 200 entries)                                                                                                                  |
| `TrackerData`   | `careerd_tracker`   | `ApplicationRecord[]` (`max 500`, `jobId` reference, `statusHistory` `max 50`, `events` `max 50` with optional one-time `reminderTaskId`)                                            |

### Storage Quota, Retention & Migrations

- `chrome.storage.local` provides a **10 MB** quota on Chrome 114 and later. CareerDot will **not** request `unlimitedStorage`.
- **Record-size validation & Retention**: Storage writes validate payload/record sizes before persisting; `ExecutionLog` (e.g., max 200 entries) and `ProfileSnapshot` (e.g., max 50 entries) use bounded FIFO retention policies.
- **Usage Monitoring & Quota Error Handling**: The storage layer monitors usage via `chrome.storage.local.getBytesInUse()` and surfaces actionable quota-warning / `QuotaExceededError` recovery paths (prune old logs or export & clear).
- **Context Restriction**: Where supported (`chrome.storage.local.setAccessLevel`), storage access is restricted to `TRUSTED_CONTEXTS` so untrusted content scripts cannot read or mutate user data directly. Minimum supported browser version is **Chrome 114+** (`minimum_chrome_version: "114"`).
- **Serialized Mutations**: `StorageController` (`src/shared/storage/controller.ts`) serializes all read-modify-write operations in the background service worker via an async promise queue while reading fresh state from `chrome.storage.local` on every operation (zero critical state retained exclusively in SW memory).
- **Migrations**: On startup, install, or `STORAGE_INIT`, `initializeOrMigrateStorage` (`src/shared/storage/migrations.ts`) runs idempotent sequential migrations (`v1 -> v2 -> ...`) after persisting `careerd_migration_backup`, validates migrated output via Zod `safeParse` before committing, and rejects unsupported future versions or corrupted data without overwriting.
- **Record & Backup Limits**: Per-collection key write guard is `2 MB` (`MAX_RECORD_BYTES`) within the `10 MB` `chrome.storage.local` quota; JSON backup import limit is `12 MB` (`MAX_IMPORT_FILE_BYTES`) to accommodate pretty-printed exports.
- **Referential Integrity & Future Job Deletion Policy**: `WorkspaceDataSchema` enforces unique `id`s across collections and verifies that every `ApplicationRecord.jobId` references an existing `JobOpportunity.id`. In Phase 06/07, deleting a `JobOpportunity` referenced by an `ApplicationRecord` must either be blocked with a confirmation prompt or cascade/archive the linked application—never silently leave orphaned records.
- **Restored Automation Safety**: Importing a backup resets `naukriIntegrationEnabled` to `false` and sets `enabled: false` on all imported `ScheduledTask` records so restored automation never executes unexpectedly without explicit user review and permission verification.
- **Export / Import / Reset**: Exports a single Zod-validated, unencrypted JSON bundle (`CareerDotBackupV1` with `format: "careerdot-backup"`, `schemaVersion: 1`, `exportedAt`, and validated workspace collections). Imports enforce the 8 MB file limit, validate schema, referential integrity, & `http:`/`https:` URLs, preview record counts, and require explicit confirmation before replacing local data. Workspace reset overwrites all CareerDot-owned keys (`CAREERDOT_STORAGE_KEYS`) with defaults in a single `storage.set()` call and clears any migration marker.

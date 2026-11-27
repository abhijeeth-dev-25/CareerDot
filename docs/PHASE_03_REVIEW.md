# CareerDot — Phase 03 Independent Reliability Review

## Review Scope

Independent technical review of the Phase 03 Storage & Persistence Engine before Phase 04 authorization, covering migration/import/reset safety, legacy theme migration ordering, storage/backup size limits, schema referential integrity, mutation serialization, restored automation safety, and runtime sender security.

## Confirmed Defects & Fixes Applied

### 1. Legacy Theme Migration Ordering (`entrypoints/background.ts`, `src/shared/storage/migrations.ts`, `src/shared/storage/schemas.ts`, `src/shared/storage/controller.ts`)

- **Defect**: `entrypoints/background.ts` calls `controller.initialize()` on `onInstalled` / `onStartup` in the service worker (which has no `window.localStorage`), creating `careerd_meta` and `careerd_settings` with `theme: 'system'`. When Popup or Dashboard subsequently opened and called `initializeStorageClient(legacyTheme)`, `initializeOrMigrateStorage` saw existing `careerd_meta` and skipped legacy theme migration, causing `ThemeProvider` to overwrite `'dark'`/`'light'` with `'system'` and delete `careerdot.theme.v1`.
- **Fix**: Added `legacyThemeChecked?: boolean` to `SchemaMetaSchema`. Background `initialize()` leaves `legacyThemeChecked: false`. The first UI context (`checkLegacyTheme: true`) migrates a valid `careerdot.theme.v1` value if `legacyThemeChecked !== true` and `settings.theme === 'system'`, then sets `legacyThemeChecked: true`. Explicit `setTheme()`, `importBackup()`, and `resetWorkspace()` also set `legacyThemeChecked: true` so stale `localStorage` values never overwrite an explicit user preference.

### 2. Production `getBytesInUse()` Fallback (`src/shared/storage/adapter.ts`, `tests/unit/setup.ts`)

- **Defect**: `adapter.ts` caught `"not implemented"` errors from `getBytesInUse()` and fell back to `local.get()`, which could mask real storage API errors in production.
- **Fix**: Removed the `"not implemented"` fallback from `src/shared/storage/adapter.ts` so `getBytesInUse()` is used directly in production and any failure normalizes to `STORAGE_READ_FAILED`. Moved the `getBytesInUse` mock into `tests/unit/setup.ts` for `fakeBrowser`.

### 3. Storage Collection & Backup Size Limits (`src/shared/storage/schemas.ts`)

- **Defect**: `MAX_RECORD_BYTES` was `512 KB` per storage key (collection), which could prematurely reject `careerd_radar` near its 500-job cap. `MAX_IMPORT_FILE_BYTES` was `5 MB`, which could reject pretty-printed JSON exports of valid workspaces near the 10 MB `chrome.storage.local` quota.
- **Fix**: Raised `MAX_RECORD_BYTES` to `2 MB` per collection key and `MAX_IMPORT_FILE_BYTES` to `8 MB`.

### 4. Schema Referential Integrity & Uniqueness (`src/shared/storage/schemas.ts`)

- **Defect**: `WorkspaceDataSchema` did not verify referential integrity between `ApplicationRecord.jobId` and `RadarCollection.jobs`, nor did collections enforce unique `id`s, unique `ScheduledTask.weekdays`, or `minExperienceYears <= maxExperienceYears` on `SavedSearch`.
- **Fix**: Added `.refine` / `.superRefine` checks for unique `id`s across all collections, unique `weekdays` on `ScheduledTaskSchema`, `minExperienceYears <= maxExperienceYears` on `SavedSearchSchema`, and `jobId` existence in `WorkspaceDataSchema` (enforced on both backup import and workspace reads).

### 5. Restored Automation Safety & Atomic Reset (`src/shared/storage/controller.ts`, `src/features/settings/DataPrivacySection.tsx`)

- **Defect**: `importBackup()` persisted `settings.naukriIntegrationEnabled` and `scheduler.tasks[].enabled` verbatim from imported JSON, and `resetWorkspace()` called `remove()` before `set()` (creating an empty-storage window on interruption).
- **Fix**: `importBackup()` now forces `settings.naukriIntegrationEnabled = false` and `enabled: false` on all imported `ScheduledTask` records, and cleans up `PRE_MIGRATION_BACKUP_KEY`. `resetWorkspace()` now overwrites all 6 canonical keys in a single `adapter.set()` call and removes `PRE_MIGRATION_BACKUP_KEY`. Added unencrypted-export and inactive-automation notices in `DataPrivacySection.tsx`.

### 6. Consistent Read/Write Serialization & Strict Sender Validation (`src/shared/storage/controller.ts`, `src/shared/messaging/runtime.ts`)

- **Defect**: `getSettings()`, `getUsage()`, and `exportBackup()` read outside `enqueueWrite()`, and `STORAGE_INIT` / `STORAGE_GET_SETTINGS` / `STORAGE_GET_USAGE` did not enforce extension-page `sender.url` path validation.
- **Fix**: Routed all `StorageController` read and write methods through `enqueueWrite()`, and restricted all `STORAGE_*` runtime messages to `sender.id === runtimeId` AND explicit `/popup.html` or `/dashboard.html` paths on the extension origin.

## Source Files Reviewed

- `src/shared/storage/adapter.ts`
- `src/shared/storage/schemas.ts`
- `src/shared/storage/controller.ts`
- `src/shared/storage/migrations.ts`
- `src/shared/storage/backup.ts`
- `src/shared/messaging/runtime.ts`
- `src/shared/messaging/storageClient.ts`
- `src/shared/theme/ThemeProvider.tsx`
- `entrypoints/background.ts`
- `tests/unit/phase03-reliability-regression.test.tsx`

## Verification Results

- `npm run lint`: 0 errors, 0 warnings
- `npm run format:check`: passed
- `npm run typecheck`: passed
- `npm run test`: 12 files, 63/63 tests passed
- `npm run build`: passed (498.09 kB)

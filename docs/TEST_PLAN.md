# CareerDot — Test Plan

## 1. Testing Strategy

CareerDot uses a three-layer testing pyramid:

1. **Unit Tests (Vitest + `wxt/testing/fake-browser`)**:
   - Pure domain logic: rule-based matching & scoring explanation, URL canonicalization, duplicate fingerprinting, headline draft validation, schedule next-occurrence & missed-run recovery, statistics calculation.
   - Foundation & Navigation: `PING`/`PONG` Zod validation, fail-closed sender identity check, structured `sendPing()` errors, `?section=` deep-link parsing & URL building, `ThemePreference` resolution & safe fallback.
   - Validation & Persistence: Zod v4 schema parsing (valid + malformed inputs, URL protocol checks, unique IDs/weekdays, referential integrity, 2 MB collection / 8 MB import limits), storage migrations (`v1 -> vN`, idempotency, future version rejection, interrupted backup recovery), serialized reads/writes, queue recovery after rejected writes, export/import round-trip, inactive-on-restore automation, FIFO retention (`ExecutionLog <= 200`, `ProfileSnapshot <= 50`), and atomic workspace reset preserving unrelated keys (Phase 03).
   - Theme & Settings UI: Legacy `careerdot.theme.v1` migration (including background-first init ordering and concurrency), canonical theme preservation, `storage.onChanged` cross-context sync, strict extension-page sender validation, and Settings `Data & Privacy` usage/export/import/reset flows (Phase 03).
   - MV3 Background & Scheduler Logic: Pure local recurrence calculation (today/passed, midnight/noon, weekdays/weekends, month/year boundaries, leap years, DST), `chrome.alarms` lifecycle & reconciliation (preserving unrelated alarms), duplicate/concurrent occurrence prevention, stale `'running'` -> `'uncertain'` recovery, missed-run grace window, notification delivery/disabled/failure handling, v1 -> v2 migration, in-flight reset guard, and Scheduler/Today/Popup/Activity UI integration (Phase 04).
2. **Component & Accessibility Tests (Vitest + React Testing Library)**:
   - Shared UI primitives (`Button`, `IconButton`, `Input`, `Select`, `Checkbox`, `Switch`, `StatusIndicator`, `Tooltip`, `Dialog`, `EmptyState`, `LoadingState`, `ErrorState`).
   - Popup and Dashboard views under `light`, `dark`, and `system` themes.
   - Interactive states: `loading`, `empty`, `error`, `success`, `disabled`.
   - Keyboard navigation (`Tab`, `Enter`, `Space`, `Escape` + focus restoration), ARIA roles/labels, live regions.
3. **End-to-End Extension Tests (Playwright + `.output/chrome-mv3`)**:
   - Launch Chromium with `--disable-extensions-except` and `--load-extension` pointing to WXT's production build.
   - Verify Popup opens and navigates to Dashboard tab.
   - Verify core user flows: create headline draft, add saved search & job opportunity, promote to Application Tracker, configure schedule, export & import JSON backup, and verify persistence across browser/extension reload.
   - **Execution Policy**: Playwright E2E tests run automatically in **GitHub Actions CI**. Locally, **never download additional Playwright browsers** without explicit user approval; use the user's existing **Google Chrome** for manual extension verification.

## 2. Quality Gates (Required Every Phase)

- `npm run lint` (ESLint with strict TypeScript rules, zero errors/warnings)
- `npm run format:check` (Prettier)
- `npm run typecheck` (`tsc --noEmit` with `strict: true`)
- `npm run test` (Vitest unit + component tests)
- `npm run build` (`wxt build` producing `.output/chrome-mv3`)
- `npm run test:e2e` (Playwright extension E2E tests in GitHub Actions CI; local manual verification in existing Google Chrome)

## 3. Test Integrity Rules

- Never weaken assertions or skip failing tests to force a green build.
- Every bug fix requires a regression test.
- Any test that cannot run in a given environment (e.g., headful/headless Chrome extension constraints) must be explicitly documented with the exact reason.

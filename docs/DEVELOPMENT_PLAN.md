# CareerDot — Development Plan

## 1. Phase Roadmap

| Phase  | Name                                        | Core Deliverables                                                                                                            | Exit Gate                                                    |
| :----- | :------------------------------------------ | :--------------------------------------------------------------------------------------------------------------------------- | :----------------------------------------------------------- |
| **00** | Product Planning & Architecture             | Complete `docs/*`, `README.md`, `CHANGELOG.md`; verify tech stack & risks                                                    | **User approval of Phase 00 docs**                           |
| **01** | Project Foundation & Testing Infrastructure | WXT + MV3 + React + TS strict + Tailwind v4 + ESLint + Prettier + Vitest (`WxtVitest`) + Playwright + icon assets + lockfile | Lint, typecheck, unit test, E2E smoke test, `wxt build` pass |
| **02** | Design System & Interface Implementation    | Design tokens, light/dark/system theme, core UI primitives, Popup & Dashboard shells with all states & WCAG 2.2 AA           | Component tests + keyboard/a11y checks + visual verification |
| **03** | Storage & Persistence Engine                | Zod v4 schemas, `chrome.storage.local` repository, schema migrations, export/import, quota bounding                          | Unit tests for CRUD, migrations, invalid import rejection    |
| **04** | Reliable Scheduler Engine                   | `chrome.alarms` integration, SW wakeup recovery, idempotent execution keys, notifications, execution history                 | Unit tests with `fakeBrowser` + SW restart simulation        |
| **05** | Naukri Profile Manager                      | Profile checklist, truthful headline drafts, snapshot history, user-approved Naukri adapter (optional host permission)       | Unit + adapter tests + permission gate verification          |
| **06** | Job Radar & Matching Engine                 | Saved searches, manual/permitted capture, eligibility filter, URL/fingerprint dedupe, explainable 0–100 scorer               | Unit tests for scoring breakdown, dedupe, edge cases         |
| **07** | Application Tracker                         | Status pipeline, follow-up dates + scheduler integration, notes, deterministic stats, Radar->Tracker promotion               | Unit + UI tests + E2E workflow test                          |
| **08** | Production Hardening                        | Security audit, error boundary/recovery, memory/quota checks, a11y audit, edge-case hardening                                | Full test suite + security checklist + E2E suite pass        |
| **09** | Release Preparation & Verification          | Final `wxt build`, packed/unpacked Chrome verification, docs & `CHANGELOG.md` finalization                                   | All checks green, release checklist signed off               |

## 2. Mandatory Workflow Per Phase

For every phase (01–09):

1. Read existing project documentation and code.
2. Identify requirements, dependencies, and risks.
3. Produce an implementation plan.
4. Obtain user approval before implementation.
5. Implement only the approved phase.
6. Write meaningful tests.
7. Run lint, formatting, type checking, unit/component tests, and production build locally (never download Playwright browsers locally without explicit user approval).
8. Perform manual browser verification in existing Google Chrome where applicable; Playwright E2E runs in GitHub Actions CI.
9. Review changes as an independent code reviewer.
10. Fix discovered defects and re-run checks.
11. Update `docs/PROGRESS.md`, `CHANGELOG.md`, and relevant docs.
12. Produce a phase completion report and stop at the gate.

## 3. Technical Risks & Mitigations

| Risk                                                                               | Impact                                               | Mitigation                                                                                                                                                                                  |
| :--------------------------------------------------------------------------------- | :--------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **TypeScript 7.0.2 vs `typescript-eslint@8.74.0`** (`peerDependencies: ts <6.1.0`) | Install/lint breakage in Phase 01                    | Pin `typescript` to `~5.8.3` or `~5.9.x` (verified `<6.1.0`) in Phase 01.                                                                                                                   |
| **Naukri DOM structure changes**                                                   | Read-only adapter breaks                             | Isolate selectors in `src/platform/naukri/`, validate extracted data with Zod, always fall back to manual input.                                                                            |
| **MV3 Service Worker termination**                                                 | Missed or duplicate scheduled runs                   | Persist all schedule state & execution keys in `chrome.storage.local`; use `chrome.alarms` exclusively.                                                                                     |
| **5 MB `chrome.storage.local` limit**                                              | Corrected: Chrome 114+ provides **10 MB**            | Enforce record-size validation, bounded FIFO retention (`ExecutionLog <= 200`, `ProfileSnapshot <= 50`), `getBytesInUse()` monitoring, and quota-error handling without `unlimitedStorage`. |
| **Chrome notification icon failure**                                               | `chrome.notifications.create` throws if icon missing | Generate & commit real `16x16`, `48x48`, `128x128` PNG files in `public/icons/` in Phase 01.                                                                                                |

## 4. Open Questions for Phase 00 Review

1. **Naukri Host Permission**: Confirm that `*://*.naukri.com/*` should be an `optional_host_permissions` entry requested only when the user enables Naukri review/capture (recommended for least privilege and Chrome Web Store approval).
2. **TypeScript Version**: Confirm pinning `typescript` to `5.x` (`<6.1.0`) so `typescript-eslint` works cleanly without `--legacy-peer-deps`.
3. **Node / Package Manager**: Local environment has Node `v22.20.0` and `npm 11.19.1` (`pnpm` is not installed). Confirm using `npm` with `package-lock.json` committed.

# Changelog

All notable changes to **CareerDot** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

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

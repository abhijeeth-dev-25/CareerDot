# Changelog

All notable changes to **CareerDot** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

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

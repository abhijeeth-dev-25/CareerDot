# CareerDot

A local-first, privacy-preserving Chrome Manifest V3 extension that helps job seekers maintain their profiles, discover suitable opportunities, organize job searches, and track applications.

## Core Principles

- **100% Local-First**: No backend server, no external database, no cloud hosting, no telemetry.
- **Deterministic & Transparent**: No runtime AI/LLM or paid APIs—rule-based matching with explainable scores.
- **Privacy & Safety**: Never stores passwords, cookies, or tokens; no CAPTCHA bypass or automatic mass applications.

## Modules

1. **Profile Manager**: Naukri profile review, truthful headline drafts, scheduled maintenance, and profile snapshot history.
2. **Job Radar**: Saved searches, permitted opportunity capture, manual import, eligibility filtering, duplicate detection, and explainable matching.
3. **Scheduler**: Custom times, recurring weekdays, missed execution recovery, notifications, and execution history.
4. **Application Tracker**: Saved jobs, application statuses, follow-up dates, notes, and basic statistics.

## Technology Stack

- **Framework**: WXT (Manifest V3)
- **UI**: React, TypeScript (strict), Tailwind CSS v4, Lucide React
- **Validation & Persistence**: Zod, `chrome.storage.local`, `chrome.alarms`
- **Testing & Quality**: Vitest, React Testing Library, Playwright, ESLint, Prettier

## Documentation

- [Product Requirements](docs/PRODUCT.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [Design System](docs/DESIGN_SYSTEM.md)
- [Development Plan](docs/DEVELOPMENT_PLAN.md)
- [Test Plan](docs/TEST_PLAN.md)
- [Security & Privacy](docs/SECURITY.md)
- [Architecture Decisions](docs/DECISIONS.md)
- [Progress](docs/PROGRESS.md)
- [Changelog](CHANGELOG.md)

## Status

Currently at **Phase 01 (Project Foundation & Testing Infrastructure)** — foundation build, unit/component tests, and Playwright extension smoke tests verified; awaiting Phase 01 review gate approval before Phase 02.

## Development Commands

```bash
npm ci               # Install locked dependencies
npm run dev          # Start WXT dev server
npm run lint         # ESLint (--max-warnings=0)
npm run format:check # Prettier check
npm run typecheck    # TypeScript strict check
npm run test         # Vitest unit & component tests
npm run build        # Production MV3 build (.output/chrome-mv3)
npm run test:e2e     # Playwright E2E (runs in GitHub Actions CI; do not download browsers locally without approval)
```

# CareerDot — Product Requirements

## 1. Overview

**CareerDot** is a local-first, privacy-preserving Chrome Manifest V3 extension designed to help job seekers maintain their profiles, discover suitable opportunities, organize job searches, and track applications.

The primary objective is **practical placement assistance**—fast, deterministic, transparent, and entirely under the user's control—without building an unnecessary SaaS backend or relying on external servers.

## 2. Non-Negotiable Constraints

- **Zero backend**: No backend server, cloud hosting, or external database.
- **Zero paid APIs or runtime AI/LLM**: All matching, drafting assistance, and filtering are deterministic and rule-based.
- **Zero telemetry**: No analytics, tracking, or external network reporting.
- **Zero credential storage**: Never store account passwords, authentication cookies, or access tokens.
- **No unauthorized automation**: No CAPTCHA bypass, anti-bot evasion, scraping behind protections, or automatic mass job applications.
- **Local-first data**: All personal data remains in `chrome.storage.local` unless explicitly exported by the user.
- **User-approved workflows**: Unattended third-party profile submissions remain disabled unless platform permission has been explicitly verified and enabled.

## 3. Target Surfaces

1. **Compact Chrome Popup** (`popup.html`):
   - At-a-glance status: next scheduled maintenance run, active job radar count, upcoming application follow-ups.
   - Quick actions: run due/manual check, capture/save current tab (when permitted), open full Dashboard.
2. **Full Dashboard** (`dashboard.html` in a dedicated extension tab):
   - Full workspace for Profile Manager, Job Radar, Scheduler, Application Tracker, and Settings/Data Management.

## 4. Product Modules & Acceptance Criteria

### 4.1 Profile Manager

Helps job seekers keep their Naukri profile accurate, current, and well-structured without fabricating experience.

- **Naukri Profile Review**: User-initiated review of an open, permitted Naukri profile page (or manually pasted/imported profile summary) checking completeness against a deterministic checklist (headline length, summary presence, skills coverage, last-updated timestamp).
- **Truthful Headline Drafts**: Local, template- and rule-based headline generator using only user-provided roles, skills, experience years, and target locations. Clearly displays character count and matched keywords.
- **Scheduled Maintenance**: Links with the Scheduler to remind the user to review/refresh their profile on chosen days/times. Unattended third-party submissions remain **disabled** by default.
- **Profile History**: Versioned local snapshots of profile headlines, summaries, and skill sets with timestamps and diff/restore support.
- **Acceptance Criteria**:
  - Users can create, preview, and save headline drafts without external API calls.
  - Profile snapshots are persisted with timestamps and can be compared or restored.
  - Unattended submission toggle is locked/disabled unless explicit platform permission is granted and verified.

### 4.2 Job Radar

Organizes job discovery with transparent, explainable matching and duplicate prevention.

- **Saved Searches**: Named search profiles (keywords, target roles, locations, experience range, work mode, excluded terms/companies).
- **Permitted Opportunity Capture**: Capture structured job details from a user-opened, permitted tab via explicit user action, or via manual form/JSON/CSV import.
- **Eligibility Filtering**: Deterministic filters (experience bounds, location/remote match, excluded keywords/companies).
- **Duplicate Detection**: Canonicalizes job URLs (stripping tracking query params) and computes a normalized `(company, title, location)` fingerprint to prevent duplicate entries.
- **Explainable Rule-Based Matching**: Computes a `0–100` match score with a transparent breakdown:
  - Matched required/preferred skills
  - Missing skills
  - Experience & location fit
  - Exclusion flags
- **Acceptance Criteria**:
  - Importing or capturing a duplicate job merges or warns rather than creating duplicate records.
  - Every job displays its match score and exact reasons why points were awarded or deducted.
  - All filters and saved searches run deterministically offline.

### 4.3 Scheduler

Reliable, MV3-compliant scheduling for profile maintenance reminders and permitted local checks.

- **Schedule Configuration**: Custom time (`HH:mm` local time), recurring weekdays (Mon–Sun), enable/disable toggle, and task type.
- **Missed Execution Recovery**: On service worker startup or alarm wakeup, detects schedules whose planned run time passed while the browser was closed; marks them as `missed` or triggers a single recovery notification/action within a configurable grace window without duplicate firing.
- **Notification Delivery**: Uses `chrome.notifications` with packaged extension icon assets and click-to-open Dashboard/action.
- **Execution History**: Bounded log of scheduled runs (`success`, `missed`, `skipped`, `failed`) with timestamps, duration, and error details.
- **Acceptance Criteria**:
  - Schedules survive Chrome restarts and MV3 service worker termination.
  - A given schedule slot never executes twice (idempotent execution key).
  - Enabling/disabling or editing a schedule immediately updates underlying `chrome.alarms`.

### 4.4 Application Tracker

Lightweight CRM-free tracker for job applications and follow-ups.

- **Saved Jobs & Statuses**: Track jobs across `saved`, `drafting`, `applied`, `interviewing`, `offer`, `rejected`, `withdrawn`, `archived`.
- **Follow-up Dates**: Optional follow-up date per application, surfaced in the Popup and Dashboard when due or overdue.
- **Notes & Links**: Local notes, source URL, compensation/location notes, and status change timestamps.
- **Basic Statistics**: Deterministic summary counts (total tracked, active pipeline, applied this week, response/interview rate) without decorative charts.
- **Acceptance Criteria**:
  - Jobs from Job Radar can be promoted to Application Tracker in one click.
  - Status transitions update `updatedAt` and preserve history.
  - Overdue follow-ups are clearly highlighted.

## 5. Non-Goals (Out of Scope)

- Cloud sync, user accounts, or multi-device backend.
- Automated bulk applying or headless browser scraping.
- AI-generated cover letters or hallucinated resume bullets.
- Complex data visualization dashboards or heavy charting libraries.

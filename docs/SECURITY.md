# CareerDot — Security & Privacy Specification

## 1. Security Posture & Threat Model

CareerDot operates entirely on the user's local machine. The primary threat vectors are:

1. **Untrusted External DOM Content**: Web pages (e.g., job boards) may contain malicious scripts, XSS payloads, or deceptive markup.
2. **Untrusted Imported Files**: User-imported JSON/CSV files may be malformed, oversized, or contain prototype-pollution / invalid URLs.
3. **Inter-Context Messaging**: Messages arriving at the Background Service Worker could come from compromised content scripts or unexpected senders.
4. **Over-privileged Permissions**: Requesting broad host permissions increases blast radius and Chrome Web Store review risk.

## 2. Trust Boundaries & Defenses

- **Strict Input Validation**: Every `chrome.runtime.onMessage` payload, imported file, and extracted page object is validated with **Zod** (`safeParse`) before touching business logic or storage. Unknown keys are stripped.
- **Sender Verification**: Background message handlers inspect `sender.id === chrome.runtime.id` and restrict privileged actions (like `DATA_IMPORT`, `SCHEDULER_RUN_NOW`) to extension pages (`sender.url?.startsWith(chrome.runtime.getURL(''))`).
- **Safe DOM Extraction**: Content scripts/adapters only read `textContent` / `innerText` and specific attributes (`href`), never `innerHTML`, and never inject unescaped HTML.
- **URL Sanitization**: Any captured or imported URL is parsed with `new URL()` and restricted to `http:` or `https:` protocols (`javascript:`, `data:`, `file:` are rejected).
- **No `eval` / Dynamic Code**: Strict MV3 Content Security Policy (`script-src 'self'; object-src 'self'`).

## 3. Credential & Privacy Guarantees

- **Zero Credential Storage**: CareerDot never asks for, reads, or stores passwords, session cookies, `localStorage` auth tokens, or OAuth tokens.
- **No `cookies` or `webRequest` permissions**.
- **No External Network Requests**: No analytics, no crash reporting servers, no AI API calls.
- **Local-Only Persistence**: Uses `chrome.storage.local` exclusively (never `chrome.storage.sync`) so job search data never leaves the local profile unless explicitly exported by the user.

## 4. Incremental Least-Privilege Permission Strategy

Permissions are added **incrementally** only in the phase that requires them:

- **Phase 01 (Foundation)**: Zero extra manifest permissions (`permissions: []`). Opening `dashboard.html` from the popup and `chrome.runtime` messaging between extension pages require no additional permissions.
- **Phase 03 (Storage Engine)**: Add `"storage"` and `minimum_chrome_version: "114"`; restrict `chrome.storage.local` access level to `TRUSTED_CONTEXTS` where supported (`setAccessLevel`); enforce `sender.id === runtimeId` and explicit extension-page origin + path (`/popup.html` or `/dashboard.html`) verification on all `STORAGE_*` operations (reads, exports, and mutations); enforce 12 MB JSON import size limits, `http:`/`https:` URL validation, referential integrity, and inactive-by-default restoration for imported tasks and integrations. Do **not** request `"unlimitedStorage"`.
- **Phase 04 (Scheduler Engine)**: Add `"alarms"` and `"notifications"`; enforce extension-page origin + path (`/popup.html` or `/dashboard.html`) verification on all `SCHEDULER_*` runtime messages; use deterministic `careerd:task:` alarm prefixes and `careerd:notif:` notification IDs; never expose sensitive profile/application details in desktop notifications; never claim external profiles/jobs/applications were modified.
- **Phase 05 (Naukri Profile Manager)**: Keep `permissions: ["storage", "alarms", "notifications"]` with **zero host permissions** — Naukri Terms of Use prohibit automated scraping/bot extensions, so CareerDot uses a user-assisted local workflow (`https://www.naukri.com/mnjuser/profile` allowlisted via `isAllowedNaukriUrl()`), enforces `PROFILE_*` extension-page sender verification, and cancels restored pending maintenance sessions on backup import.
- **Phase 06 (Job Radar & Deterministic Matching Engine)**: Keep `permissions: ["storage", "alarms", "notifications"]` with **zero host permissions** — LinkedIn (`https://www.linkedin.com/legal/user-agreement`), Wellfound (`https://wellfound.com/terms`), Indeed (`https://www.indeed.com/legal`), and Naukri (`https://www.naukri.com/termsconditions`) prohibit automated scraping/crawling and provide no free public job-seeker search API; CareerDot supports user-initiated search URL navigation, manual/pasted/JSON job capture, `SafeHttpUrlSchema` credential/protocol rejection, `RADAR_*` extension-page sender verification, and dismissing pending `searchReviews` on backup import.
- **Phase 07 (Application Tracker)**: Keep `permissions: ["storage", "alarms", "notifications"]` with **zero host permissions** — enforces `APPLICATION_*` extension-page sender verification, validates `meetingUrl` via `SafeHttpUrlSchema`, protects `jobId` referential integrity, neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`) in CSV export, and never accesses email/calendar accounts or submits applications automatically.
- **No `tabs`, `scripting`, `cookies`, or `<all_urls>`** without a documented feature requirement and explicit user consent. If optional permission is denied or revoked, CareerDot degrades gracefully to manual import/copy-paste workflows.

### Unattended Automation Guardrail

- Unattended third-party profile submissions are **hard-disabled** in code and UI unless explicit platform permission is verified (`chrome.permissions.contains(...)`) AND the user has explicitly opted in. Even then, CareerDot never bypasses CAPTCHAs, anti-bot checks, or login walls.

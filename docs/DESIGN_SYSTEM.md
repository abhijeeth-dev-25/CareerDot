# CareerDot — Design System

## 1. Brand Identity & Logo System

CareerDot uses a single canonical geometric symbol—**Polar Orbit**—defined in [polar-orbit.svg](file:///Users/abhijeethkar/Desktop/CareerDot/src/assets/polar-orbit.svg), rendered inline via [BrandMark.tsx](file:///Users/abhijeethkar/Desktop/CareerDot/src/shared/ui/BrandMark.tsx), and rasterized into `16`, `32`, `48`, and `128` px PNG extension icons (`public/icons/`).

- **Canonical Geometry (`24×24` viewBox)**: `#191919` squircle (`x=0.5, y=0.5, width=23, height=23, rx=5.5`), `#F3F1ED` open orbital arc (`r=6.8`, `stroke-width=2.1`, gap `-65°` to `-25°`), `#F3F1ED` central dot (`r=2.35`), and `#B6A48A` destination dot at `-45°` (`r=1.85`).
- **16px Optical Adjustment**: At `16px`, stroke width scales to `2.35`, central dot to `2.5`, and destination dot to `2.0` (normalized to `24×24`) to preserve crispness without changing the mark's proportions.
- **Rules**: Monochromatic charcoal/ivory with restrained warm taupe/sand accent. Never use blue square backgrounds, initials, gradients, or glows.

## 2. Warm-Neutral Color System

### Light Appearance

- `--bg-canvas`: `#FAF9F6` (Warm ivory canvas)
- `--bg-sidebar`: `#F0EFEB` (Warm stone sidebar)
- `--bg-surface`: `#FFFFFF` (Elevated surface)
- `--bg-subtle`: `#E9E7E2` (Hover & segmented track)
- `--border-default`: `#E2E0DA` (1px warm hairline)
- `--text-primary`: `#20201E` (~15.5:1 on `#FAF9F6`)
- `--text-secondary`: `#666560` (~5.3:1 on `#FAF9F6`, ≥ 4.7:1 on `#F0EFEB`)
- `--brand-accent`: `#78664F` (~5.1:1 on `#FAF9F6`)
- `--action-primary-bg`: `#20201E` / `--action-primary-fg`: `#FAF9F6` (~15.5:1)

### Dark Appearance

- `--bg-canvas`: `#141414` (Deep charcoal canvas)
- `--bg-sidebar`: `#191919` (Sidebar charcoal)
- `--bg-surface`: `#242424` (Elevated surface)
- `--bg-subtle`: `#2C2C2B` (Hover & segmented track)
- `--border-default`: `#2E2E2D` (Dark hairline)
- `--text-primary`: `#F3F1ED` (~16.4:1 on `#141414`)
- `--text-secondary`: `#999894` (~6.3:1 on `#141414`, ~4.8:1 on `#242424`)
- `--brand-accent`: `#B6A48A` (~7.6:1 on `#141414`)
- `--action-primary-bg`: `#F3F1ED` / `--action-primary-fg`: `#141414` (~16.4:1)

Semantic green, amber, and red are reserved strictly for meaningful status indicators.

> **Phase 02.1 Persistence Note**: Theme preference (`light`, `dark`, `system`) is stored in `window.localStorage` (`careerdot.theme.v1`) per extension origin so Phase 02.1 requires zero `storage` manifest permission. Unified `chrome.storage.local` persistence will be wired in Phase 03.

## 3. Typography & Layout Structure

- **Font Stack**: `-apple-system, BlinkMacSystemFont, system-ui, sans-serif` + `ui-monospace` with `tabular-nums`.
- **Popup (`360px` wide)**: Menu-bar utility layout with `BrandMark` header, `Upcoming` reminders summary, `Workspace` quick-access rows (`Profile Manager`, `Job Radar`, `Applications`), monochromatic `Open Workspace` button (`10px` radius), and quiet `Local · Private` footer.
  - _Chrome Native Popup Limitation_: Chrome's `action.default_popup` renders inside a native OS/Chromium popup frame whose outer corners are controlled by the browser—CSS `background: transparent` on `html`/`body` causes black/white corner artifacts. Therefore, `html`/`body` retain solid `--bg-canvas`, while the popup root container applies `rounded-[16px] overflow-hidden` cleanly inside the native frame without double borders or outer padding.
- **Dashboard (`dashboard.html`)**: `228px` brand-led sidebar with three visually separated groups (`Workspace`, `Planning`, `System`), `48px` top toolbar, `Today` (`overview`) focused on upcoming reminders and career organization, honest empty states without developer phase jargon, and `Diagnostics` tucked cleanly into `Settings`.
- **Profiles Workspace (Phase 05)**: Preserves the warm-neutral grouped layout with a top status summary bar, maintenance session bar, segmented sub-views (`Drafts & Editor`, `Snapshots & Diff`, `Maintenance History`, `Visibility Log`), and explicit confirmation dialogs distinguishing local drafts from confirmed remote Naukri updates.
- **Job Radar Workspace (Phase 06)**: Uses a compact list-and-detail layout (`Opportunities` | `Saved Searches`), warm-neutral filter toolbar (search, eligibility, min score, employment, location, sort), explicit eligibility `StatusIndicator` pills, 5-category heuristic score breakdown, skill-gap display, and user-initiated platform search buttons.
- **Application Tracker Workspace (Phase 07)**: Uses a compact summary bar with derived counts, filterable list-and-detail layout, status/next-action/notes editor with unsaved-edit switch guard, chronological timeline, interview/follow-up event manager, and native CSV export.

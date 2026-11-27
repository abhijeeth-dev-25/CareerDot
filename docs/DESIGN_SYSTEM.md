# CareerDot — Design System

## 1. Design Philosophy

CareerDot follows a **restrained, high-craft productivity** aesthetic inspired by the information hierarchy of Linear, Raycast, and Things—without copying their interfaces.

- **Clarity over decoration**: No gradients, no glassmorphism, no excessive rounded cards, and no decorative charts.
- **High information density with breathing room**: Crisp 1px hairlines, clear typographic hierarchy, and consistent alignment.
- **Accessible by default**: Target **WCAG 2.2 AA** across light and dark themes.

## 2. Color Tokens

Implemented via CSS custom properties and Tailwind CSS v4 `@theme` tokens:

### Light Theme

- `--bg-canvas`: `#FAFAFA` (App background)
- `--bg-surface`: `#FFFFFF` (Panels, list rows, popovers)
- `--bg-subtle`: `#F4F4F5` (Secondary surfaces, hover states)
- `--border-default`: `#E4E4E7` (1px structural hairlines)
- `--text-primary`: `#18181B` (Headings, primary labels — >15:1 contrast)
- `--text-secondary`: `#52525B` (Metadata, timestamps — >7:1 contrast)
- `--accent-primary`: `#2563EB` (Accessible blue primary actions)
- `--accent-hover`: `#1D4ED8`

### Dark Theme

- `--bg-canvas`: `#09090B`
- `--bg-surface`: `#111113`
- `--bg-subtle`: `#18181B`
- `--border-default`: `#27272A`
- `--text-primary`: `#FAFAFA`
- `--text-secondary`: `#A1A1AA`
- `--accent-primary`: `#3B82F6`
- `--accent-hover`: `#60A5FA`

### Semantic Status Tokens

- **Success**: `#15803D` (light) / `#4ADE80` (dark)
- **Warning**: `#B45309` (light) / `#FBBF24` (dark)
- **Danger**: `#B91C1C` (light) / `#F87171` (dark)
- **Info**: `#1D4ED8` (light) / `#60A5FA` (dark)

Themes support `light`, `dark`, and `system` (`prefers-color-scheme`) via a `data-theme` / `.dark` class applied before first paint to prevent flash of unstyled theme.

## 3. Typography & Spacing

- **Font Family**: Native system UI stack (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`).
- **Monospace**: `ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace` for match scores, timestamps, and schema versions.
- **Tabular Numbers**: `font-variant-numeric: tabular-nums` on all counts, dates, and percentages.
- **Scale**:
  - Page Title: `18px` / `600` (`leading-6`)
  - Section Heading: `14px` / `600` (`leading-5`)
  - Body / Row Primary: `13px` / `400–500` (`leading-5`)
  - Caption / Metadata: `12px` / `400` (`leading-4`)
- **Spacing & Radius**: 4px base grid (`4, 8, 12, 16, 24px`). Subtle border radius (`4px`–`6px` for inputs/buttons/rows, `8px` for dialogs).

## 4. Layout Architecture

### 4.1 Chrome Popup (`380px` width, `<= 540px` height)

- **Header**: App mark, current status indicator, quick theme/dashboard button.
- **Summary Strip**: Next scheduled reminder, due follow-ups count, radar matches count.
- **Quick Actions**: Run due check, Capture current tab (if permitted), Open Dashboard.
- **Recent Activity**: Compact 3-item list of latest events or due follow-ups.

### 4.2 Full Dashboard (`dashboard.html`)

- **Left Navigation Rail (`220px` fixed)**: Overview, Profile Manager, Job Radar, Scheduler, Application Tracker, Settings.
- **Main Workspace**: Max-width `1080px`, single-column or clean master-detail split (`1fr` list + `360px` inspector drawer).

## 5. Interactive States & Accessibility

Every interactive component (`Button`, `Input`, `Select`, `Switch`, `Dialog`, `ListRow`) MUST implement:

- **States**: `default`, `hover`, `focus-visible`, `loading` (disabled + spinner/label), `disabled`, `empty` (actionable empty state), `error` (inline message with recovery action), and `success` (non-blocking confirmation).
- **Keyboard Navigation**: Full `Tab` order, `Escape` closes dialogs/drawers, `Enter`/`Space` activates controls.
- **Focus Management**: Visible `2px` focus ring (`outline-offset: 2px`), focus trapped inside open modals and restored on close.
- **Reduced Motion**: Wrap all transitions in `@media (prefers-reduced-motion: no-preference)` or Tailwind `motion-safe:` / `motion-reduce:transition-none`.

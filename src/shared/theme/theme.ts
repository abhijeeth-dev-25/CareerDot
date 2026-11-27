import { z } from 'zod';

export const ThemePreferenceSchema = z.enum(['light', 'dark', 'system']);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;
export type ResolvedTheme = 'light' | 'dark';

const THEME_STORAGE_KEY = 'careerdot.theme.v1';

/**
 * Resolves a ThemePreference against the OS color-scheme media query.
 */
export function resolveTheme(
  preference: ThemePreference,
  systemPrefersDark: boolean,
): ResolvedTheme {
  if (preference === 'system') {
    return systemPrefersDark ? 'dark' : 'light';
  }
  return preference;
}

/**
 * Checks whether the current environment prefers dark mode.
 */
export function getSystemPrefersDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

/**
 * Reads the persisted Phase 02 theme preference from localStorage.
 * Note: Extension-wide chrome.storage.local persistence is deferred to Phase 03.
 */
export function readThemePreference(): ThemePreference {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    const parsed = ThemePreferenceSchema.safeParse(raw);
    return parsed.success ? parsed.data : 'system';
  } catch {
    return 'system';
  }
}

/**
 * Saves the Phase 02 theme preference to localStorage (best-effort).
 */
export function writeThemePreference(preference: ThemePreference): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

/**
 * Applies the resolved theme to document.documentElement before/during render.
 */
export function applyThemeToDocument(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.documentElement.setAttribute('data-theme', resolved);
}

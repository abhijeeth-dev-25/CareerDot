import { z } from 'zod';

export const ThemePreferenceSchema = z.enum(['light', 'dark', 'system']);
export type ThemePreference = z.infer<typeof ThemePreferenceSchema>;
export type ResolvedTheme = 'light' | 'dark';

export const LEGACY_THEME_STORAGE_KEY = 'careerdot.theme.v1';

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
 * Reads the legacy Phase 02 theme preference from localStorage if valid, or undefined.
 */
export function readLegacyThemePreference(): ThemePreference | undefined {
  try {
    const raw = window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
    if (raw === null) {
      return undefined;
    }
    const parsed = ThemePreferenceSchema.safeParse(raw);
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Removes legacy localStorage theme key after canonical chrome.storage.local migration.
 */
export function clearLegacyThemePreference(): void {
  try {
    window.localStorage.removeItem(LEGACY_THEME_STORAGE_KEY);
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

/**
 * Reads the legacy localStorage theme preference with 'system' fallback.
 */
export function readThemePreference(): ThemePreference {
  return readLegacyThemePreference() ?? 'system';
}

/**
 * Writes the legacy localStorage theme preference (best-effort, used as initial render hint).
 */
export function writeThemePreference(preference: ThemePreference): void {
  try {
    window.localStorage.setItem(LEGACY_THEME_STORAGE_KEY, preference);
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

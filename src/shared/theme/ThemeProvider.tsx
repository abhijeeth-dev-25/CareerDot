import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { initializeStorageClient, setThemeClient } from '@/src/shared/messaging/storageClient';
import { STORAGE_KEYS, UserSettingsSchema } from '@/src/shared/storage';
import {
  ThemePreferenceSchema,
  applyThemeToDocument,
  clearLegacyThemePreference,
  getSystemPrefersDark,
  readLegacyThemePreference,
  resolveTheme,
  type ResolvedTheme,
  type ThemePreference,
} from './theme';

interface ThemeContextValue {
  preference: ThemePreference;
  resolved: ResolvedTheme;
  setPreference: (next: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(
    () => readLegacyThemePreference() ?? 'system',
  );
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => getSystemPrefersDark());

  const resolved = resolveTheme(preference, systemPrefersDark);

  useEffect(() => {
    applyThemeToDocument(resolved);
  }, [resolved]);

  useEffect(() => {
    let cancelled = false;
    const legacyTheme = readLegacyThemePreference();

    const syncInitialTheme = async () => {
      const result = await initializeStorageClient(legacyTheme);
      if (cancelled) return;

      if (result.ok) {
        setPreferenceState(result.data.settings.theme);
        if (legacyTheme !== undefined) {
          clearLegacyThemePreference();
        }
      }
    };

    void syncInitialTheme();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleStorageChanged = (
      changes: Record<string, { newValue?: unknown }>,
      areaName: string,
    ) => {
      if (areaName !== 'local') {
        return;
      }
      const settingsChange = changes[STORAGE_KEYS.SETTINGS];
      if (!settingsChange) {
        return;
      }
      const parsed = UserSettingsSchema.safeParse(settingsChange.newValue);
      setPreferenceState(parsed.success ? parsed.data.theme : 'system');
    };

    browser.storage.onChanged.addListener(handleStorageChanged);
    return () => {
      browser.storage.onChanged.removeListener(handleStorageChanged);
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches);
    };
    media.addEventListener('change', handleChange);
    return () => {
      media.removeEventListener('change', handleChange);
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    const parsed = ThemePreferenceSchema.safeParse(next);
    const safeNext: ThemePreference = parsed.success ? parsed.data : 'system';
    setPreferenceState(safeNext);
    void setThemeClient(safeNext);
  }, []);

  return (
    <ThemeContext.Provider value={{ preference, resolved, setPreference }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider.');
  }
  return ctx;
}

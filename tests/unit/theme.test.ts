import { describe, expect, it } from 'vitest';
import {
  applyThemeToDocument,
  readThemePreference,
  resolveTheme,
  writeThemePreference,
} from '@/src/shared/theme/theme';

describe('theme utilities', () => {
  it('resolves system preference against OS color scheme', () => {
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
  });

  it('reads and writes theme preference safely with fallback', () => {
    window.localStorage.clear();
    expect(readThemePreference()).toBe('system');

    writeThemePreference('dark');
    expect(readThemePreference()).toBe('dark');

    window.localStorage.setItem('careerdot.theme.v1', 'invalid-theme');
    expect(readThemePreference()).toBe('system');
  });

  it('applies resolved theme to documentElement data-theme', () => {
    applyThemeToDocument('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    applyThemeToDocument('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });
});

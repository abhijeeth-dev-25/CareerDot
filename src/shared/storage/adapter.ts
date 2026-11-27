import { CareerDotStorageError, normalizeStorageError } from './errors';
import { MAX_RECORD_BYTES } from './schemas';

export type StorageAccessLevel = 'TRUSTED_CONTEXTS' | 'TRUSTED_AND_UNTRUSTED_CONTEXTS';

export interface StorageAdapter {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  getBytesInUse(keys?: string | string[] | null): Promise<number>;
  setAccessLevel?: ((accessLevel: StorageAccessLevel) => Promise<void>) | undefined;
}

/**
 * Validates that each serialized value in a write batch fits within conservative record-size limits.
 */
export function assertRecordSizesWithinLimit(
  items: Record<string, unknown>,
  maxBytes: number = MAX_RECORD_BYTES,
): void {
  const encoder = new TextEncoder();
  for (const [key, value] of Object.entries(items)) {
    const serialized = JSON.stringify(value);
    const bytes = encoder.encode(serialized).byteLength;
    if (bytes > maxBytes) {
      throw new CareerDotStorageError(
        'RECORD_TOO_LARGE',
        `Storage key "${key}" exceeds the ${String(Math.round(maxBytes / 1024))} KB record size limit (${String(bytes)} bytes).`,
      );
    }
  }
}

/**
 * Creates a thin adapter around browser.storage.local with explicit error normalization.
 */
export function createBrowserStorageAdapter(): StorageAdapter {
  const local = browser.storage.local as typeof browser.storage.local & {
    setAccessLevel?: (options: { accessLevel: StorageAccessLevel }) => Promise<void>;
    getBytesInUse?: (keys?: string | string[] | null) => Promise<number>;
  };

  return {
    async get(keys) {
      try {
        return await local.get(keys ?? undefined);
      } catch (err) {
        throw normalizeStorageError(
          err,
          'STORAGE_READ_FAILED',
          'Failed to read from local extension storage.',
        );
      }
    },

    async set(items) {
      assertRecordSizesWithinLimit(items);
      try {
        await local.set(items);
      } catch (err) {
        throw normalizeStorageError(
          err,
          'STORAGE_WRITE_FAILED',
          'Failed to write to local extension storage.',
        );
      }
    },

    async remove(keys) {
      try {
        await local.remove(keys);
      } catch (err) {
        throw normalizeStorageError(
          err,
          'STORAGE_WRITE_FAILED',
          'Failed to remove keys from local extension storage.',
        );
      }
    },

    async getBytesInUse(keys) {
      try {
        if (typeof local.getBytesInUse === 'function') {
          return await local.getBytesInUse(keys ?? null);
        }
        throw new CareerDotStorageError(
          'STORAGE_READ_FAILED',
          'chrome.storage.local.getBytesInUse is not available in this browser.',
        );
      } catch (err) {
        throw normalizeStorageError(
          err,
          'STORAGE_READ_FAILED',
          'Failed to measure local storage usage.',
        );
      }
    },

    setAccessLevel:
      typeof local.setAccessLevel === 'function'
        ? async (accessLevel: StorageAccessLevel) => {
            if (typeof local.setAccessLevel === 'function') {
              await local.setAccessLevel({ accessLevel });
            }
          }
        : undefined,
  };
}

/**
 * Restricts chrome.storage.local to TRUSTED_CONTEXTS where supported (Chrome 102+).
 * Best-effort: returns false if unsupported or failed without crashing extension startup.
 */
export async function configureStorageAccessLevel(adapter: StorageAdapter): Promise<boolean> {
  if (typeof adapter.setAccessLevel !== 'function') {
    return false;
  }
  try {
    await adapter.setAccessLevel('TRUSTED_CONTEXTS');
    return true;
  } catch {
    return false;
  }
}

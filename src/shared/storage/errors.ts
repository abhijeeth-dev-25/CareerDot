export type StorageErrorCode =
  | 'QUOTA_EXCEEDED'
  | 'RECORD_TOO_LARGE'
  | 'STORAGE_READ_FAILED'
  | 'STORAGE_WRITE_FAILED'
  | 'VALIDATION_FAILED'
  | 'CORRUPTED_DATA'
  | 'UNSUPPORTED_VERSION'
  | 'MIGRATION_FAILED'
  | 'IMPORT_FAILED'
  | 'UNAUTHORIZED';

export interface SerializedStorageError {
  code: StorageErrorCode;
  message: string;
}

/**
 * Structured error for CareerDot local storage, migration, and backup operations.
 */
export class CareerDotStorageError extends Error {
  readonly code: StorageErrorCode;
  override readonly cause?: unknown;

  constructor(code: StorageErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'CareerDotStorageError';
    this.code = code;
    this.cause = cause;
  }

  toSerialized(): SerializedStorageError {
    return {
      code: this.code,
      message: this.message,
    };
  }
}

/**
 * Normalizes an unknown thrown value from browser.storage into a CareerDotStorageError.
 */
export function normalizeStorageError(
  err: unknown,
  fallbackCode: StorageErrorCode,
  fallbackMessage: string,
): CareerDotStorageError {
  if (err instanceof CareerDotStorageError) {
    return err;
  }

  const rawMessage = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
  const lower = rawMessage.toLowerCase();

  if (
    lower.includes('quota') ||
    lower.includes('kquota_bytes') ||
    lower.includes('exceeded') ||
    (err instanceof DOMException && err.name === 'QuotaExceededError')
  ) {
    return new CareerDotStorageError(
      'QUOTA_EXCEEDED',
      'Local storage quota (10 MB) exceeded. Export a backup and clear older logs or snapshots to free space.',
      err,
    );
  }

  return new CareerDotStorageError(
    fallbackCode,
    rawMessage.trim().length > 0 ? rawMessage : fallbackMessage,
    err,
  );
}

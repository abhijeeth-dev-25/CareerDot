import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';

beforeEach(() => {
  fakeBrowser.reset();
  Object.assign(fakeBrowser.storage.local, {
    getBytesInUse: vi.fn(async (keys?: string | string[] | null) => {
      const data = await fakeBrowser.storage.local.get(keys ?? undefined);
      return new TextEncoder().encode(JSON.stringify(data)).byteLength;
    }),
  });
});

afterEach(() => {
  cleanup();
});

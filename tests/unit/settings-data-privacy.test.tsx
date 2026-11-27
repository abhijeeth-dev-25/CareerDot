import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { DataPrivacySection } from '@/src/features/settings/DataPrivacySection';
import { handleRuntimeMessage } from '@/src/shared/messaging/runtime';
import {
  MAX_IMPORT_FILE_BYTES,
  StorageController,
  createBrowserStorageAdapter,
} from '@/src/shared/storage';

const RUNTIME_ID = 'careerdot-test-id';
const BASE_URL = `chrome-extension://${RUNTIME_ID}/`;

function wireBackgroundMock(controller: StorageController) {
  vi.spyOn(fakeBrowser.runtime, 'sendMessage').mockImplementation((msg: unknown) => {
    return handleRuntimeMessage(
      msg,
      { id: RUNTIME_ID, url: `${BASE_URL}dashboard.html` },
      RUNTIME_ID,
      BASE_URL,
      '0.1.0',
      controller,
    ) as never;
  });
}

describe('Settings DataPrivacySection', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    // Mock URL.createObjectURL / revokeObjectURL in jsdom
    Object.defineProperty(URL, 'createObjectURL', {
      writable: true,
      value: vi.fn(() => 'blob:mock-url'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      writable: true,
      value: vi.fn(),
    });
  });

  it('displays actual local storage usage and supports export backup', async () => {
    const user = userEvent.setup();
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('dark');
    wireBackgroundMock(controller);

    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(() => undefined);

    render(<DataPrivacySection onOpenGuarantees={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId('storage-usage-text')).toHaveTextContent('/ 10.00 MB');
    });

    await user.click(screen.getByRole('button', { name: /Export Backup/i }));

    await waitFor(() => {
      expect(screen.getByTestId('data-privacy-feedback')).toHaveTextContent(/Backup exported/i);
    });
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
  });

  it('shows preview dialog on valid import, supports cancel, and restores on confirm', async () => {
    const user = userEvent.setup();
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('dark');
    wireBackgroundMock(controller);

    const exported = await controller.exportBackup();
    const modified = structuredClone(exported);
    modified.data.settings.theme = 'light';

    render(<DataPrivacySection onOpenGuarantees={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByTestId('storage-usage-text')).toBeInTheDocument();
    });

    const input = screen.getByTestId('backup-file-input');
    const validFile = new File([JSON.stringify(modified)], 'backup.json', {
      type: 'application/json',
    });

    await user.upload(input, validFile);

    await waitFor(() => {
      expect(screen.getByText('Confirm Backup Restoration')).toBeInTheDocument();
      expect(
        screen.getByText(/Importing this backup will replace all existing local CareerDot/i),
      ).toBeInTheDocument();
    });

    // Cancel preserves existing 'dark' theme
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect((await controller.getSettings()).theme).toBe('dark');

    // Upload again and confirm
    await user.upload(input, validFile);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Replace Workspace Data' })).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Replace Workspace Data' }));

    await waitFor(() => {
      expect(screen.getByTestId('data-privacy-feedback')).toHaveTextContent(
        /Restored workspace from "backup.json"/i,
      );
    });
    expect((await controller.getSettings()).theme).toBe('light');
  });

  it('rejects oversized or malformed backup files without modifying existing data', async () => {
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('dark');
    wireBackgroundMock(controller);

    render(<DataPrivacySection onOpenGuarantees={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByTestId('storage-usage-text')).toBeInTheDocument();
    });

    const input = screen.getByTestId('backup-file-input');

    // Invalid JSON
    const invalidFile = new File(['{bad-json'], 'bad.json', { type: 'application/json' });
    fireEvent.change(input, { target: { files: [invalidFile] } });
    await waitFor(() => {
      expect(screen.getByTestId('data-privacy-feedback')).toHaveTextContent(/not valid JSON/i);
    });

    // Oversized file
    const oversized = new File(['x'], 'huge.json', { type: 'application/json' });
    Object.defineProperty(oversized, 'size', { value: MAX_IMPORT_FILE_BYTES + 1 });
    fireEvent.change(input, { target: { files: [oversized] } });
    await waitFor(() => {
      expect(screen.getByTestId('data-privacy-feedback')).toHaveTextContent(/exceeds the 12 MB/i);
    });

    expect((await controller.getSettings()).theme).toBe('dark');
  });

  it('supports cancel and confirm on Reset Workspace while offering export first', async () => {
    const user = userEvent.setup();
    const controller = new StorageController(createBrowserStorageAdapter());
    await controller.initialize('dark');
    wireBackgroundMock(controller);

    render(<DataPrivacySection onOpenGuarantees={vi.fn()} />);
    await waitFor(() => {
      expect(screen.getByTestId('storage-usage-text')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /Reset Workspace/i }));
    expect(screen.getByText('Reset CareerDot Workspace?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export Backup First' })).toBeInTheDocument();

    // Cancel keeps 'dark'
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect((await controller.getSettings()).theme).toBe('dark');

    // Confirm resets to 'system'
    await user.click(screen.getByRole('button', { name: /Reset Workspace/i }));
    await user.click(screen.getByRole('button', { name: 'Confirm Reset' }));

    await waitFor(() => {
      expect(screen.getByTestId('data-privacy-feedback')).toHaveTextContent(
        /workspace data has been reset/i,
      );
    });
    expect((await controller.getSettings()).theme).toBe('system');
  });
});

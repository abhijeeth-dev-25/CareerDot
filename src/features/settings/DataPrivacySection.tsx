import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Download, RefreshCw, RotateCcw, Upload } from 'lucide-react';
import {
  exportBackupClient,
  getStorageUsageClient,
  importBackupClient,
  resetWorkspaceClient,
} from '@/src/shared/messaging/storageClient';
import {
  MAX_IMPORT_FILE_BYTES,
  parseAndPreviewBackup,
  type BackupImportPreview,
  type StorageUsageInfo,
} from '@/src/shared/storage';
import { Button, Dialog, ErrorState, LoadingState, StatusIndicator } from '@/src/shared/ui';

export interface DataPrivacySectionProps {
  onOpenGuarantees: () => void;
}

type UsageState =
  | { status: 'loading' }
  | { status: 'ready'; info: StorageUsageInfo }
  | { status: 'error'; message: string };

type ActionFeedback =
  { kind: 'idle' } | { kind: 'success'; message: string } | { kind: 'error'; message: string };

interface PendingImport {
  rawJson: string;
  fileName: string;
  preview: BackupImportPreview;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${String(bytes)} B`;
  }
  const kb = bytes / 1024;
  if (kb < 1024) {
    return `${kb.toFixed(1)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(2)} MB`;
}

function triggerJsonDownload(filename: string, data: unknown): number {
  const pretty = JSON.stringify(data, null, 2);
  const encoder = new TextEncoder();
  const prettyBytes = encoder.encode(pretty).byteLength;
  const json = prettyBytes <= MAX_IMPORT_FILE_BYTES ? pretty : JSON.stringify(data);
  const actualBytes = encoder.encode(json).byteLength;
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  return actualBytes;
}

export function DataPrivacySection({ onOpenGuarantees }: DataPrivacySectionProps) {
  const [usage, setUsage] = useState<UsageState>({ status: 'loading' });
  const [feedback, setFeedback] = useState<ActionFeedback>({ kind: 'idle' });
  const [busyAction, setBusyAction] = useState<'export' | 'import' | 'reset' | null>(null);
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadUsage = useCallback(async () => {
    setUsage({ status: 'loading' });
    const result = await getStorageUsageClient();
    if (!result.ok) {
      setUsage({ status: 'error', message: result.error });
      return;
    }
    setUsage({ status: 'ready', info: result.data });
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const result = await getStorageUsageClient();
      if (cancelled) return;
      if (!result.ok) {
        setUsage({ status: 'error', message: result.error });
        return;
      }
      setUsage({ status: 'ready', info: result.data });
    };
    void run();

    const handleChange = (_changes: Record<string, unknown>, areaName: string) => {
      if (areaName === 'local') {
        void run();
      }
    };
    browser.storage.onChanged.addListener(handleChange);
    return () => {
      cancelled = true;
      browser.storage.onChanged.removeListener(handleChange);
    };
  }, []);

  const handleExport = async (): Promise<boolean> => {
    setBusyAction('export');
    setFeedback({ kind: 'idle' });
    const result = await exportBackupClient();
    setBusyAction(null);

    if (!result.ok) {
      setFeedback({ kind: 'error', message: result.error });
      return false;
    }

    const dateStamp = result.data.exportedAt.slice(0, 10);
    try {
      const bytes = triggerJsonDownload(`careerdot-backup-${dateStamp}.json`, result.data);
      setFeedback({
        kind: 'success',
        message: `Backup exported (${formatBytes(bytes)}).`,
      });
      return true;
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to download backup file.',
      });
      return false;
    }
  };

  const handleFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }

    setFeedback({ kind: 'idle' });

    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setFeedback({
        kind: 'error',
        message: `Backup file "${file.name}" exceeds the ${String(Math.round(MAX_IMPORT_FILE_BYTES / (1024 * 1024)))} MB size limit.`,
      });
      return;
    }

    try {
      const rawJson = await file.text();
      const { preview } = parseAndPreviewBackup(rawJson);
      setPendingImport({ rawJson, fileName: file.name, preview });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to validate backup file.',
      });
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport) return;
    setBusyAction('import');
    setFeedback({ kind: 'idle' });

    const result = await importBackupClient(pendingImport.rawJson);
    setBusyAction(null);

    if (!result.ok) {
      setPendingImport(null);
      setFeedback({ kind: 'error', message: result.error });
      return;
    }

    const importedName = pendingImport.fileName;
    setPendingImport(null);
    setFeedback({
      kind: 'success',
      message: `Restored workspace from "${importedName}".`,
    });
    void loadUsage();
  };

  const handleConfirmReset = async () => {
    setBusyAction('reset');
    setFeedback({ kind: 'idle' });

    const result = await resetWorkspaceClient();
    setBusyAction(null);
    setResetDialogOpen(false);

    if (!result.ok) {
      setFeedback({ kind: 'error', message: result.error });
      return;
    }

    setFeedback({
      kind: 'success',
      message: 'CareerDot workspace data has been reset to defaults.',
    });
    void loadUsage();
  };

  return (
    <section aria-labelledby="privacy-heading">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3
          id="privacy-heading"
          className="text-xs font-semibold tracking-wider text-[var(--text-secondary)] uppercase"
        >
          Data &amp; Privacy
        </h3>
        <Button
          size="sm"
          variant="ghost"
          leftIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          onClick={() => {
            void loadUsage();
          }}
        >
          Refresh Usage
        </Button>
      </div>

      <div className="divide-y divide-[var(--border-default)] rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-[13px] font-medium text-[var(--text-primary)]">
              Local-first guarantees
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Zero backend, zero telemetry, zero credential storage.
            </p>
          </div>
          <Button variant="secondary" size="sm" onClick={onOpenGuarantees}>
            View Guarantees
          </Button>
        </div>

        <div className="px-4 py-3.5" data-testid="storage-usage-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[13px] font-medium text-[var(--text-primary)]">
                Local storage usage
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Stored on this device in Chrome local extension storage (10 MB quota).
              </p>
            </div>
            {usage.status === 'ready' && (
              <span
                className="tabular-nums font-mono text-xs text-[var(--text-primary)]"
                data-testid="storage-usage-text"
              >
                {formatBytes(usage.info.bytesInUse)} / {formatBytes(usage.info.quotaBytes)} (
                {String(usage.info.percentUsed)}%)
              </span>
            )}
          </div>

          <div className="mt-2.5" aria-live="polite">
            {usage.status === 'loading' && <LoadingState label="Measuring local storage usage…" />}
            {usage.status === 'error' && (
              <ErrorState
                title="Unable to read storage usage"
                message={usage.message}
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      void loadUsage();
                    }}
                  >
                    Retry
                  </Button>
                }
              />
            )}
            {usage.status === 'ready' && (
              <div
                className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-subtle)]"
                role="progressbar"
                aria-label="Local storage usage"
                aria-valuenow={usage.info.percentUsed}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <div
                  className="h-full rounded-full bg-[var(--brand-accent)] transition-all"
                  style={{ width: `${String(Math.max(usage.info.percentUsed, 1))}%` }}
                />
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-[13px] font-medium text-[var(--text-primary)]">
              Backup &amp; Restore
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Export an unencrypted JSON backup (may contain personal data) or restore a previous
              backup.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              aria-label="Select backup JSON file"
              data-testid="backup-file-input"
              onChange={(e) => {
                void handleFileSelected(e);
              }}
            />
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
              loading={busyAction === 'export'}
              disabled={busyAction !== null}
              onClick={() => {
                void handleExport();
              }}
            >
              Export Backup
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Upload className="h-3.5 w-3.5" aria-hidden="true" />}
              loading={busyAction === 'import'}
              disabled={busyAction !== null}
              onClick={() => {
                fileInputRef.current?.click();
              }}
            >
              Import Backup
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
          <div>
            <p className="text-[13px] font-medium text-[var(--text-primary)]">Reset workspace</p>
            <p className="text-xs text-[var(--text-secondary)]">
              Delete all CareerDot local data and reinitialize clean defaults.
            </p>
          </div>
          <Button
            variant="danger"
            size="sm"
            leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
            disabled={busyAction !== null}
            onClick={() => {
              setFeedback({ kind: 'idle' });
              setResetDialogOpen(true);
            }}
          >
            Reset Workspace
          </Button>
        </div>
      </div>

      {feedback.kind !== 'idle' && (
        <div
          className="mt-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-3.5 py-2.5"
          aria-live="polite"
          data-testid="data-privacy-feedback"
        >
          <StatusIndicator
            tone={feedback.kind === 'success' ? 'success' : 'danger'}
            label={feedback.message}
          />
        </div>
      )}

      <Dialog
        open={pendingImport !== null}
        onClose={() => {
          if (busyAction !== 'import') {
            setPendingImport(null);
          }
        }}
        title="Confirm Backup Restoration"
        description={
          pendingImport ? `File: ${pendingImport.fileName}` : 'Review backup contents before import'
        }
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={busyAction === 'import'}
              onClick={() => {
                setPendingImport(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              loading={busyAction === 'import'}
              onClick={() => {
                void handleConfirmImport();
              }}
            >
              Replace Workspace Data
            </Button>
          </>
        }
      >
        {pendingImport && (
          <div className="space-y-3">
            <p className="rounded-md border border-[var(--border-default)] bg-[var(--bg-subtle)] px-3 py-2 text-xs font-medium text-[var(--text-primary)]">
              Warning: Importing this backup will replace all existing local CareerDot workspace
              data. Restored schedules and integrations remain inactive until you review and enable
              them.
            </p>
            <dl className="divide-y divide-[var(--border-subtle)] rounded-md border border-[var(--border-default)] text-xs">
              <div className="flex justify-between px-3 py-1.5">
                <dt>Exported</dt>
                <dd className="tabular-nums font-mono text-[var(--text-primary)]">
                  {pendingImport.preview.exportedAt}
                </dd>
              </div>
              <div className="flex justify-between px-3 py-1.5">
                <dt>Theme</dt>
                <dd className="capitalize text-[var(--text-primary)]">
                  {pendingImport.preview.theme}
                </dd>
              </div>
              <div className="flex justify-between px-3 py-1.5">
                <dt>Profile draft</dt>
                <dd className="text-[var(--text-primary)]">
                  {pendingImport.preview.hasProfileDraft ? 'Included' : 'None'}
                </dd>
              </div>
              <div className="flex justify-between px-3 py-1.5">
                <dt>Profile snapshots</dt>
                <dd className="tabular-nums text-[var(--text-primary)]">
                  {pendingImport.preview.profileSnapshots}
                </dd>
              </div>
              <div className="flex justify-between px-3 py-1.5">
                <dt>Saved searches</dt>
                <dd className="tabular-nums text-[var(--text-primary)]">
                  {pendingImport.preview.savedSearches}
                </dd>
              </div>
              <div className="flex justify-between px-3 py-1.5">
                <dt>Job opportunities</dt>
                <dd className="tabular-nums text-[var(--text-primary)]">
                  {pendingImport.preview.jobs}
                </dd>
              </div>
              <div className="flex justify-between px-3 py-1.5">
                <dt>Scheduled tasks / Logs</dt>
                <dd className="tabular-nums text-[var(--text-primary)]">
                  {pendingImport.preview.scheduledTasks} / {pendingImport.preview.executionLogs}
                </dd>
              </div>
              <div className="flex justify-between px-3 py-1.5">
                <dt>Tracked applications</dt>
                <dd className="tabular-nums text-[var(--text-primary)]">
                  {pendingImport.preview.applications}
                </dd>
              </div>
            </dl>
          </div>
        )}
      </Dialog>

      <Dialog
        open={resetDialogOpen}
        onClose={() => {
          if (busyAction !== 'reset') {
            setResetDialogOpen(false);
          }
        }}
        title="Reset CareerDot Workspace?"
        description="This action cannot be undone unless you export a backup first."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              disabled={busyAction !== null}
              onClick={() => {
                setResetDialogOpen(false);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              loading={busyAction === 'export'}
              disabled={busyAction !== null}
              onClick={() => {
                void handleExport();
              }}
            >
              Export Backup First
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={busyAction === 'reset'}
              disabled={busyAction !== null}
              onClick={() => {
                void handleConfirmReset();
              }}
            >
              Confirm Reset
            </Button>
          </>
        }
      >
        <div className="space-y-2 text-xs">
          <p>
            Resetting will permanently delete all CareerDot-owned local data from this browser,
            including:
          </p>
          <ul className="list-disc space-y-1 pl-4">
            <li>Theme and workspace settings</li>
            <li>Profile drafts and saved profile snapshots</li>
            <li>Saved searches and captured job opportunities</li>
            <li>Scheduled tasks and execution history logs</li>
            <li>Tracked job applications and private notes</li>
          </ul>
          <p className="pt-1 text-[var(--text-secondary)]">
            Unrelated Chrome settings, bookmarks, history, and other extensions are not affected.
          </p>
        </div>
      </Dialog>
    </section>
  );
}

import { useCallback, useEffect, useState } from 'react';
import { Activity, ExternalLink, RefreshCw } from 'lucide-react';
import { sendPing, type PongResponse } from '@/src/shared/messaging/ping';

type PingStatus =
  | { state: 'loading' }
  | { state: 'connected'; data: PongResponse }
  | { state: 'error'; message: string };

export function PopupApp() {
  const [status, setStatus] = useState<PingStatus>({ state: 'loading' });

  const checkHealth = useCallback(async () => {
    setStatus({ state: 'loading' });
    try {
      const result = await sendPing();
      if (!result.ok) {
        setStatus({ state: 'error', message: result.error });
        return;
      }
      setStatus({ state: 'connected', data: result });
    } catch (err) {
      setStatus({
        state: 'error',
        message: err instanceof Error ? err.message : 'Unable to reach background worker.',
      });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const result = await sendPing();
        if (cancelled) return;
        if (!result.ok) {
          setStatus({ state: 'error', message: result.error });
          return;
        }
        setStatus({ state: 'connected', data: result });
      } catch (err) {
        if (cancelled) return;
        setStatus({
          state: 'error',
          message: err instanceof Error ? err.message : 'Unable to reach background worker.',
        });
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleOpenDashboard = async () => {
    const url = browser.runtime.getURL('/dashboard.html');
    await browser.tabs.create({ url });
  };

  return (
    <main className="w-[360px] p-4 font-sans">
      <header className="flex items-center justify-between border-b border-zinc-200 pb-3">
        <div>
          <h1 className="text-sm font-semibold text-zinc-900">CareerDot</h1>
          <p className="text-xs text-zinc-500">Foundation UI — Phase 01</p>
        </div>
        <span className="rounded border border-zinc-200 bg-zinc-100 px-2 py-0.5 font-mono text-[11px] text-zinc-700">
          MV3
        </span>
      </header>

      <section className="mt-3 rounded-md border border-zinc-200 bg-white p-3" aria-live="polite">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-700">
            <Activity className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            Service Worker
          </span>
          <button
            type="button"
            onClick={() => void checkHealth()}
            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-zinc-600 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-blue-600"
            aria-label="Re-check service worker"
          >
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Ping
          </button>
        </div>

        <div className="mt-2 text-xs">
          {status.state === 'loading' && <p className="text-zinc-500">Checking connection…</p>}
          {status.state === 'connected' && (
            <p className="text-emerald-700" data-testid="sw-status">
              Connected (v{status.data.version})
            </p>
          )}
          {status.state === 'error' && (
            <p className="text-red-700" data-testid="sw-status">
              {status.message}
            </p>
          )}
        </div>
      </section>

      <div className="mt-3">
        <button
          type="button"
          onClick={() => void handleOpenDashboard()}
          className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
        >
          Open Dashboard
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </main>
  );
}

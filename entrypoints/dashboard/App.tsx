import { useCallback, useEffect, useState } from 'react';
import { Activity, Briefcase, CalendarClock, FileText, Radar, RefreshCw } from 'lucide-react';
import { sendPing, type PongResponse } from '@/src/shared/messaging/ping';

type ModuleId = 'overview' | 'profile' | 'radar' | 'scheduler' | 'tracker';

const MODULES: ReadonlyArray<{ id: ModuleId; label: string; phase: string }> = [
  { id: 'overview', label: 'Overview', phase: 'Phase 01 Foundation' },
  { id: 'profile', label: 'Profile Manager', phase: 'Scheduled for Phase 05' },
  { id: 'radar', label: 'Job Radar', phase: 'Scheduled for Phase 06' },
  { id: 'scheduler', label: 'Scheduler', phase: 'Scheduled for Phase 04' },
  { id: 'tracker', label: 'Application Tracker', phase: 'Scheduled for Phase 07' },
];

export function DashboardApp() {
  const [activeModule, setActiveModule] = useState<ModuleId>('overview');
  const [swInfo, setSwInfo] = useState<PongResponse | null>(null);
  const [swError, setSwError] = useState<string | null>(null);

  const pingBackground = useCallback(async () => {
    setSwError(null);
    try {
      const result = await sendPing();
      if (!result.ok) {
        setSwError(result.error);
        return;
      }
      setSwInfo(result);
    } catch (err) {
      setSwError(err instanceof Error ? err.message : 'Background worker unreachable.');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const result = await sendPing();
        if (cancelled) return;
        if (!result.ok) {
          setSwError(result.error);
          return;
        }
        setSwInfo(result);
      } catch (err) {
        if (cancelled) return;
        setSwError(err instanceof Error ? err.message : 'Background worker unreachable.');
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  const current = MODULES.find((m) => m.id === activeModule) ?? MODULES[0];

  const renderIcon = (id: ModuleId) => {
    switch (id) {
      case 'overview':
        return <Activity className="h-4 w-4" aria-hidden="true" />;
      case 'profile':
        return <FileText className="h-4 w-4" aria-hidden="true" />;
      case 'radar':
        return <Radar className="h-4 w-4" aria-hidden="true" />;
      case 'scheduler':
        return <CalendarClock className="h-4 w-4" aria-hidden="true" />;
      case 'tracker':
        return <Briefcase className="h-4 w-4" aria-hidden="true" />;
    }
  };

  return (
    <div className="flex min-h-screen bg-zinc-50 text-zinc-900">
      <aside className="w-56 shrink-0 border-r border-zinc-200 bg-white p-4">
        <div className="mb-6">
          <h1 className="text-base font-semibold tracking-tight text-zinc-900">CareerDot</h1>
          <p className="text-xs text-zinc-500">Foundation UI — Phase 01</p>
        </div>

        <nav aria-label="Primary modules" className="space-y-1">
          {MODULES.map((mod) => {
            const isActive = mod.id === activeModule;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => {
                  setActiveModule(mod.id);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-xs font-medium focus-visible:outline-2 focus-visible:outline-blue-600 ${
                  isActive
                    ? 'bg-blue-50 text-blue-700'
                    : 'text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900'
                }`}
              >
                {renderIcon(mod.id)}
                <span>{mod.label}</span>
              </button>
            );
          })}
        </nav>
      </aside>

      <main className="flex-1 p-8">
        <div className="mx-auto max-w-3xl">
          <div className="mb-6 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Temporary Foundation UI (Phase 01). Complete design system and product modules will be
            implemented in Phases 02–07.
          </div>

          <header className="mb-6 flex items-center justify-between border-b border-zinc-200 pb-4">
            <div>
              <h2 className="text-lg font-semibold text-zinc-900">{current?.label}</h2>
              <p className="text-xs text-zinc-500">{current?.phase}</p>
            </div>
            <button
              type="button"
              onClick={() => void pingBackground()}
              className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 focus-visible:outline-2 focus-visible:outline-blue-600"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              Ping Service Worker
            </button>
          </header>

          <section className="rounded-md border border-zinc-200 bg-white p-4" aria-live="polite">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Extension Health
            </h3>
            {swInfo && (
              <dl className="mt-3 grid grid-cols-3 gap-4 text-xs" data-testid="dashboard-sw-info">
                <div>
                  <dt className="text-zinc-500">Status</dt>
                  <dd className="mt-0.5 font-medium text-emerald-700">{swInfo.type}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Version</dt>
                  <dd className="mt-0.5 font-mono text-zinc-900">{swInfo.version}</dd>
                </div>
                <div>
                  <dt className="text-zinc-500">Timestamp</dt>
                  <dd className="mt-0.5 font-mono text-zinc-900">{swInfo.timestamp}</dd>
                </div>
              </dl>
            )}
            {swError && (
              <p className="mt-2 text-xs text-red-700" data-testid="dashboard-sw-error">
                {swError}
              </p>
            )}
            {!swInfo && !swError && <p className="mt-2 text-xs text-zinc-500">Connecting…</p>}
          </section>
        </div>
      </main>
    </div>
  );
}

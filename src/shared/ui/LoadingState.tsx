import { Loader2 } from 'lucide-react';

export interface LoadingStateProps {
  label?: string;
}

export function LoadingState({ label = 'Loading…' }: LoadingStateProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-center gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-2.5 text-xs text-[var(--text-secondary)]"
    >
      <Loader2
        className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)]"
        aria-hidden="true"
      />
      <span>{label}</span>
    </div>
  );
}

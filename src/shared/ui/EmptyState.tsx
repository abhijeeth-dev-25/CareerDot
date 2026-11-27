import type { ReactNode } from 'react';

export interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-6">
      <div className="flex h-8 w-8 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-sidebar)] text-[var(--brand-accent)]">
        {icon}
      </div>
      <div className="space-y-1">
        <h3 className="text-[13px] font-semibold tracking-tight text-[var(--text-primary)]">
          {title}
        </h3>
        <p className="max-w-prose text-xs leading-relaxed text-[var(--text-secondary)]">
          {description}
        </p>
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

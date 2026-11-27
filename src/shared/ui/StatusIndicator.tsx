export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export interface StatusIndicatorProps {
  tone?: StatusTone;
  label: string;
  className?: string;
}

const TONE_CLASSES: Record<StatusTone, { badge: string; dot: string }> = {
  neutral: {
    badge: 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-default)]',
    dot: 'bg-[var(--text-muted)]',
  },
  info: {
    badge: 'bg-[var(--status-info-bg)] text-[var(--status-info-fg)] border-[var(--border-default)]',
    dot: 'bg-[var(--status-info-fg)]',
  },
  success: {
    badge:
      'bg-[var(--status-success-bg)] text-[var(--status-success-fg)] border-[var(--border-default)]',
    dot: 'bg-[var(--status-success-fg)]',
  },
  warning: {
    badge:
      'bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)] border-[var(--border-default)]',
    dot: 'bg-[var(--status-warning-fg)]',
  },
  danger: {
    badge:
      'bg-[var(--status-danger-bg)] text-[var(--status-danger-fg)] border-[var(--border-default)]',
    dot: 'bg-[var(--status-danger-fg)]',
  },
};

export function StatusIndicator({ tone = 'neutral', label, className = '' }: StatusIndicatorProps) {
  const styles = TONE_CLASSES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-medium ${styles.badge} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${styles.dot}`} aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

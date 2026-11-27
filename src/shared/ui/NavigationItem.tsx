import type { ButtonHTMLAttributes, ReactNode } from 'react';

export interface NavigationItemProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: ReactNode;
  label: string;
  active?: boolean;
  trailing?: ReactNode;
}

export function NavigationItem({
  icon,
  label,
  active = false,
  trailing,
  className = '',
  type = 'button',
  ...rest
}: NavigationItemProps) {
  return (
    <button
      type={type}
      aria-current={active ? 'page' : undefined}
      className={`cd-transition flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[13px] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50 ${
        active
          ? 'bg-[var(--bg-selected)] font-semibold text-[var(--text-primary)]'
          : 'font-medium text-[var(--nav-text-inactive)] hover:bg-[var(--bg-selected)] hover:text-[var(--text-primary)]'
      } ${className}`}
      {...rest}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span
          className={`inline-flex shrink-0 ${
            active ? 'text-[var(--brand-accent)]' : 'text-[var(--nav-text-inactive)]'
          }`}
        >
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </span>
      {trailing && <span className="shrink-0">{trailing}</span>}
    </button>
  );
}

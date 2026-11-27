import { useId, type InputHTMLAttributes } from 'react';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  label: string;
  description?: string | undefined;
}

export function Checkbox({ label, description, id, className = '', ...rest }: CheckboxProps) {
  const generatedId = useId();
  const checkboxId = id ?? generatedId;
  const descId = description ? `${checkboxId}-desc` : undefined;

  return (
    <div className={`flex items-start gap-2.5 ${className}`}>
      <input
        id={checkboxId}
        type="checkbox"
        aria-describedby={descId}
        className="mt-0.5 h-4 w-4 shrink-0 rounded border-[var(--border-strong)] accent-[var(--accent-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50"
        {...rest}
      />
      <div className="space-y-0.5">
        <label
          htmlFor={checkboxId}
          className="block text-[13px] font-medium text-[var(--text-primary)]"
        >
          {label}
        </label>
        {description && (
          <p id={descId} className="text-xs text-[var(--text-secondary)]">
            {description}
          </p>
        )}
      </div>
    </div>
  );
}

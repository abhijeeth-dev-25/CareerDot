import { useId } from 'react';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  hideLabel?: boolean | undefined;
  description?: string | undefined;
  disabled?: boolean;
  id?: string | undefined;
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  hideLabel = false,
  description,
  disabled = false,
  id,
}: SwitchProps) {
  const generatedId = useId();
  const switchId = id ?? generatedId;
  const labelId = `${switchId}-label`;
  const descId = description ? `${switchId}-desc` : undefined;

  return (
    <div className="flex items-center justify-between gap-4">
      <div className={hideLabel ? 'sr-only' : 'space-y-0.5'}>
        <label
          id={labelId}
          htmlFor={switchId}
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
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={descId}
        disabled={disabled}
        onClick={() => {
          onCheckedChange(!checked);
        }}
        className={`cd-transition relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border border-transparent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--focus-ring)] disabled:cursor-not-allowed disabled:opacity-50 ${
          checked ? 'bg-[var(--action-primary-bg)]' : 'bg-[var(--border-strong)]'
        }`}
      >
        <span
          aria-hidden="true"
          className={`cd-transition pointer-events-none inline-block h-4 w-4 rounded-full shadow-xs ${
            checked ? 'translate-x-4 bg-[var(--action-primary-fg)]' : 'translate-x-0.5 bg-white'
          }`}
        />
      </button>
    </div>
  );
}

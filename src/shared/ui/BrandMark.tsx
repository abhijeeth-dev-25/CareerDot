export interface BrandMarkProps {
  size?: number;
  variant?: 'badge' | 'mark';
  className?: string;
}

/**
 * Canonical CareerDot "Polar Orbit" geometric symbol.
 * Shares exact 24x24 coordinates with src/assets/polar-orbit.svg and public/icons/*.png.
 */
export function BrandMark({ size = 22, variant = 'badge', className = '' }: BrandMarkProps) {
  const isBadge = variant === 'badge';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      {isBadge && <rect x="0.5" y="0.5" width="23" height="23" rx="5.5" fill="#191919" />}
      <path
        d="M18.16 9.13A6.8 6.8 0 1 1 14.87 5.84"
        stroke={isBadge ? '#F3F1ED' : 'currentColor'}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="2.35" fill={isBadge ? '#F3F1ED' : 'currentColor'} />
      <circle cx="16.81" cy="7.19" r="1.85" fill={isBadge ? '#B6A48A' : 'var(--brand-accent)'} />
    </svg>
  );
}

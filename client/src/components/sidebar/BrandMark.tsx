import { Link } from 'react-router-dom';
import { useBrandLogo, useBrandName } from '../../features/tenancy/useTenant.js';
import { cn } from '../../utils/cn.js';

/** Portal logo + name from the published theme (falls back to an initial). */
export const BrandMark = ({ subtitle, compact = false, to = '/' }: { subtitle?: string; compact?: boolean; to?: string }) => {
  const name = useBrandName();
  const logo = useBrandLogo();
  return (
    <Link to={to} className="group flex min-w-0 items-center gap-2.5 rounded-ui focus-visible:outline-offset-4">
      {logo ? (
        <img src={logo} alt="" className={cn('shrink-0 object-contain', compact ? 'h-8 max-w-24' : 'h-9 max-w-28')} />
      ) : (
        <span className={cn('flex shrink-0 items-center justify-center rounded-ui bg-primary font-semibold text-primary-fg', compact ? 'h-8 w-8 text-sm' : 'h-9 w-9 text-base')}>
          {name.charAt(0).toUpperCase()}
        </span>
      )}
      <span className="min-w-0">
        <span className={cn('block truncate font-semibold text-ink', compact ? 'text-sm' : 'text-[0.9375rem]')} style={{ fontFamily: 'var(--font-heading)' }}>{name}</span>
        {subtitle && !compact && <span className="block truncate text-xs text-muted">{subtitle}</span>}
      </span>
    </Link>
  );
};

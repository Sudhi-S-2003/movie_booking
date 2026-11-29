import { Link } from 'react-router-dom';
import { MapPin, ChevronRight } from 'lucide-react';

interface TheatreCardProps {
  theatre: any;
}

/** Cinema card: name, city/address, first few amenities. */
export const TheatreCard = ({ theatre }: TheatreCardProps) => {
  const amenities: string[] = Array.isArray(theatre?.amenities) ? theatre.amenities : [];
  return (
    <Link to={`/theatre/${theatre?._id}`}
      className="group flex flex-col justify-between gap-4 rounded-card border border-line bg-surface p-4 transition-colors hover:border-ink/25 sm:p-5">
      <div className="min-w-0 space-y-1">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-semibold text-ink group-hover:text-primary">{theatre?.name}</h3>
          <ChevronRight size={18} className="mt-0.5 shrink-0 text-muted" aria-hidden />
        </div>
        <p className="flex items-center gap-1 text-xs text-muted">
          <MapPin size={12} aria-hidden /> {theatre?.city}
        </p>
        {theatre?.address && <p className="truncate text-sm text-muted">{theatre.address}</p>}
      </div>
      {amenities.length > 0 && (
        <div className="flex flex-wrap gap-1.5 border-t border-line pt-3">
          {amenities.slice(0, 4).map((item) => (
            <span key={item} className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-xs text-muted">{item}</span>
          ))}
          {amenities.length > 4 && <span className="px-1 text-xs text-muted">+{amenities.length - 4} more</span>}
        </div>
      )}
    </Link>
  );
};

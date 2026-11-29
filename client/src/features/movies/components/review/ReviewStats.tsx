import React from 'react';
import { Star } from 'lucide-react';

interface ReviewStatsProps {
  stats: any;
  /** @deprecated ignored; colours come from the theme. */
  accentColor?: string;
}

/** Average rating (out of 10) + per-score breakdown bars. */
export const ReviewStats: React.FC<ReviewStatsProps> = ({ stats }) => {
  const total: number = stats?.totalReviews ?? 0;
  const avg: number = Number(stats?.averageRating) || 0;
  const breakdown = Array.from({ length: 10 }, (_, i) => {
    const score = 10 - i;
    const item = Array.isArray(stats?.breakdown) ? stats.breakdown.find((b: any) => b?._id === score) : null;
    return { score, count: item?.count ?? 0 };
  });

  return (
    <div className="grid grid-cols-1 gap-4 rounded-card border border-line bg-surface p-5 sm:grid-cols-[10rem_1fr] sm:gap-8">
      <div className="flex flex-col items-center justify-center text-center">
        <p className="flex items-center gap-1.5 text-4xl font-semibold tabular-nums text-ink">
          <Star size={24} className="fill-amber-400 text-amber-400" aria-hidden />{total ? avg.toFixed(1) : '—'}
        </p>
        <p className="mt-1 text-xs text-muted">out of 10 · {total} {total === 1 ? 'review' : 'reviews'}</p>
      </div>
      <ul className="grid grid-cols-1 gap-x-8 gap-y-1.5 sm:grid-cols-2" aria-label="Rating breakdown">
        {breakdown.map(({ score, count }) => (
          <li key={score} className="flex items-center gap-3 text-xs">
            <span className="w-4 tabular-nums text-muted">{score}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink/10">
              <div className="h-full rounded-full bg-primary" style={{ width: `${total ? (count / total) * 100 : 0}%` }} />
            </div>
            <span className="w-6 text-right tabular-nums text-muted">{count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

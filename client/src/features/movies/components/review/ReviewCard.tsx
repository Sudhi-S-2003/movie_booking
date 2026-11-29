import React from 'react';
import { Star } from 'lucide-react';
import { Avatar } from '../../../../components/ui/index.js';

interface ReviewCardProps {
  review: any;
}

export const ReviewCard: React.FC<ReviewCardProps> = ({ review }) => {
  const author = review?.userId && typeof review.userId === 'object' ? review.userId : null;
  const name: string = author?.name || 'Anonymous';
  return (
    <article className="space-y-3 rounded-card border border-line bg-surface p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={name} src={author?.avatar ?? null} size="sm" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-ink">{name}</p>
            {review?.createdAt && <p className="text-xs text-muted">{new Date(review.createdAt).toLocaleDateString()}</p>}
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-ink">
          <Star size={12} className="fill-amber-400 text-amber-400" aria-hidden /> {review?.rating}/10
        </span>
      </div>
      {review?.comment && <p className="line-clamp-6 whitespace-pre-line text-sm leading-relaxed text-ink/90">{review.comment}</p>}
    </article>
  );
};

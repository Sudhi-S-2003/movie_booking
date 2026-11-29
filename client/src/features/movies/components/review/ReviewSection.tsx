import React, { useState } from 'react';
import { MessageSquare, PenLine } from 'lucide-react';
import { useReviews } from '../../../../hooks/useReviews.js';
import { useAuthStore } from '../../../../store/authStore.js';
import { Button, EmptyState, Pager, SegmentedControl, Skeleton } from '../../../../components/ui/index.js';
import { ReviewCard } from './ReviewCard.js';
import { ReviewStats } from './ReviewStats.js';
import { ReviewModal } from './ReviewModal.js';
import { toast } from '../../../../utils/toast.js';

interface ReviewSectionProps {
  targetId: string;
  targetType: 'Movie' | 'Theatre';
  targetName?: string;
  /** @deprecated layout is the same everywhere now. */
  split?: boolean;
}

type Sort = 'newest' | 'highest' | 'lowest';
const SORTS: { value: Sort; label: string }[] = [
  { value: 'newest', label: 'Newest' },
  { value: 'highest', label: 'Highest' },
  { value: 'lowest', label: 'Lowest' },
];

/** Rating summary, sort, review list and a composer modal. */
export const ReviewSection: React.FC<ReviewSectionProps> = ({ targetId, targetType, targetName }) => {
  const { isAuthenticated } = useAuthStore();
  const { reviews, stats, pagination, isLoading, page, setPage, sort, setSort, submitReview, isSubmitting } = useReviews(targetId, targetType);
  const [composerOpen, setComposerOpen] = useState(false);

  const handleReviewSubmit = async (reviewData: { rating: number; comment: string }) => {
    try {
      await submitReview(reviewData);
      setComposerOpen(false);
      toast.success('Thanks, your review is posted');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to submit review');
    }
  };

  const changeSort = (s: Sort) => { setSort(s); setPage(1); };

  return (
    <div className="space-y-4">
      <ReviewModal
        isOpen={composerOpen}
        onClose={() => setComposerOpen(false)}
        targetName={targetName || (targetType === 'Movie' ? 'this movie' : 'this cinema')}
        targetType={targetType}
        isSubmitting={isSubmitting}
        onSubmit={handleReviewSubmit}
      />

      <ReviewStats stats={stats} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedControl<Sort> label="Sort reviews" size="sm" value={sort} options={SORTS} onChange={changeSort} />
        {isAuthenticated && (
          <Button size="sm" onClick={() => setComposerOpen(true)}><PenLine size={14} aria-hidden /> Write a review</Button>
        )}
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-32 rounded-card" />)}</div>
      ) : reviews.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {reviews.map((review: any) => <ReviewCard key={review._id} review={review} />)}
        </div>
      ) : (
        <EmptyState className="rounded-card border border-dashed border-line bg-surface"
          icon={<MessageSquare className="h-5 w-5" aria-hidden />}
          title="No reviews yet"
          description={isAuthenticated ? 'Be the first to share what you thought.' : 'Sign in to write the first review.'}
          {...(isAuthenticated ? { action: <Button variant="secondary" size="sm" onClick={() => setComposerOpen(true)}>Write a review</Button> } : {})} />
      )}

      {pagination && pagination.totalPages > 1 && <Pager page={page} totalPages={pagination.totalPages} onChange={setPage} />}
    </div>
  );
};

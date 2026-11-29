import React, { useState } from 'react';
import { Star } from 'lucide-react';
import { Button, Field, Modal, Textarea } from '../../../../components/ui/index.js';

interface ReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetName: string;
  targetType: string;
  /** @deprecated ignored — colours come from the theme. */
  accentColor?: string;
  isSubmitting: boolean;
  onSubmit: (review: { rating: number; comment: string }) => Promise<void>;
}

const TIPS = ['Be descriptive and honest', 'Mention specific highlights', 'Keep it respectful', 'Avoid spoilers'];

export const ReviewModal: React.FC<ReviewModalProps> = ({
  isOpen,
  onClose,
  targetName,
  targetType,
  isSubmitting,
  onSubmit,
}) => {
  const [newReview, setNewReview] = useState({ rating: 10, comment: '' });
  const [hoverRating, setHoverRating] = useState(0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newReview.comment.trim()) return;
    await onSubmit(newReview);
    setNewReview({ rating: 10, comment: '' });
  };

  const shown = hoverRating || newReview.rating;

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      title="Share your experience"
      description={`How would you rate ${targetName}?`}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="review-form" loading={isSubmitting}>
            {isSubmitting ? 'Submitting…' : 'Post review'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6 md:flex-row">
        <form id="review-form" onSubmit={handleSubmit} className="flex-1 space-y-5">
          <div className="space-y-2">
            <p className="text-sm font-medium text-ink">Rating (1–10)</p>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex gap-0.5" onMouseLeave={() => setHoverRating(0)}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((star) => (
                  <div
                    key={star}
                    className="relative cursor-pointer p-0.5 transition-transform hover:scale-110"
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const isHalf = e.clientX - rect.left < rect.width / 2;
                      setNewReview({ ...newReview, rating: isHalf ? star - 0.5 : star });
                    }}
                    onMouseMove={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const isHalf = e.clientX - rect.left < rect.width / 2;
                      setHoverRating(isHalf ? star - 0.5 : star);
                    }}
                  >
                    <Star size={22} className="text-muted/50" fill="none" />
                    <div
                      className="pointer-events-none absolute inset-0.5 overflow-hidden"
                      style={{ width: shown >= star ? '100%' : shown === star - 0.5 ? '50%' : '0%' }}
                    >
                      <Star size={22} className="text-yellow-500" fill="currentColor" />
                    </div>
                  </div>
                ))}
              </div>
              <span className="rounded-ui bg-yellow-500/10 px-3 py-1 text-lg font-semibold text-yellow-500">{shown}</span>
            </div>
          </div>

          <Field label="Your review" required>
            <Textarea
              required
              value={newReview.comment}
              onChange={(e) => setNewReview({ ...newReview, comment: e.target.value })}
              placeholder={targetType === 'Movie' ? 'Tell us about the plot, acting and experience…' : 'How were the seats, sound and overall atmosphere?'}
              className="h-40 resize-none"
            />
          </Field>
        </form>

        <aside className="hidden w-56 space-y-3 rounded-card bg-surface-2 p-5 md:block">
          <h4 className="text-sm font-semibold text-ink">Tips for a helpful review</h4>
          <ul className="space-y-2">
            {TIPS.map((tip) => (
              <li key={tip} className="flex gap-2 text-xs leading-relaxed text-muted">
                <span className="mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-primary" />
                {tip}
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </Modal>
  );
};

import React from 'react';
import { useParams, Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { ReviewSection } from '../components/review/ReviewSection.js';
import { useMovieDetails } from '../../../hooks/useMovieDetails.js';
import { useTheatreDetails } from '../../../hooks/useTheatreDetails.js';
import { SEO } from '../../../components/common/SEO.js';
import { EmptyState, Skeleton } from '../../../components/ui/index.js';

export const ReviewsPage: React.FC<{ type: 'Movie' | 'Theatre' }> = ({ type }) => {
  const { id } = useParams();

  // Each hook is disabled when its id is undefined, so only the relevant one fetches.
  const movieData = useMovieDetails(type === 'Movie' ? id : undefined, undefined, undefined);
  const theatreData = useTheatreDetails(type === 'Theatre' ? id : undefined, undefined);

  const target: any = type === 'Movie' ? movieData.movie : theatreData.theatre;
  const loading = type === 'Movie' ? movieData.movieLoading : theatreData.theatreLoading;
  const backTo = type === 'Movie' ? `/movie/${id}` : `/theatre/${id}`;

  if (loading) return <div className="mx-auto max-w-5xl space-y-3 py-8"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-28 w-full rounded-card" /></div>;
  if (!target) return <EmptyState title="Not found" description="We couldn’t find what you were looking for." />;

  const title: string = type === 'Movie' ? target.title : target.name;
  const subtitle = type === 'Movie' ? (Array.isArray(target.genres) ? target.genres.join(' · ') : '') : [target.address, target.city].filter(Boolean).join(', ');

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-16 pt-2">
      <SEO title={title || 'Reviews'} description={`Read and write reviews for ${title}. See what others are saying about this ${type.toLowerCase()}.`} />
      <header className="flex items-center gap-4">
        {type === 'Movie' && target.posterUrl && (
          <img src={target.posterUrl} alt="" className="hidden aspect-[2/3] w-16 rounded-ui border border-line object-cover sm:block" />
        )}
        <div className="min-w-0">
          <Link to={backTo} className="inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-ink">
            <ChevronLeft size={16} aria-hidden /> Back to {type === 'Movie' ? 'movie' : 'cinema'}
          </Link>
          <h1 className="text-2xl font-semibold text-ink">Reviews for {title}</h1>
          {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
        </div>
      </header>
      <ReviewSection targetId={id!} targetType={type} targetName={title} />
    </div>
  );
};

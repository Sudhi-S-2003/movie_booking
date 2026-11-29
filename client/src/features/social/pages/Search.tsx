import { useSearchParams, Link } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { toast } from '../../../utils/toast.js';
import { motion, AnimatePresence } from 'framer-motion';
import { Search as SearchIcon, MapPin, Star, ChevronRight, Heart, BookmarkCheck } from 'lucide-react';
import { searchApi } from '../../../services/api/index.js';
import { SEO } from '../../../components/common/SEO.js';
import { SITE_CONFIG } from '../../../config/site.config.js';
import { PAGE_META } from '../../../constants/seo.constants.js';

export const Search = () => {
  const [searchParams] = useSearchParams();
  const query = searchParams.get('q') || '';
  const [results, setResults] = useState<{ movies: any[], theatres: any[] }>({ movies: [], theatres: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!query) {
      setLoading(false);
      return;
    }

    setLoading(true);
    searchApi.unified(query)
      .then(res => {
        setResults(res.results);
      })
      .catch(err => { console.error('Search failed:', err); toast.error('Search failed. Please try again.'); })
      .finally(() => setLoading(false));
  }, [query]);

  const formatInterestCount = (count: number) => {
    if (count >= 1000) return (count / 1000).toFixed(1) + 'k';
    return count.toString();
  };

  if (loading) {
    return (
      <div className="min-h-screen pt-32 px-4 max-w-7xl mx-auto">
        <div className="animate-pulse space-y-8">
          <div className="h-10 bg-surface-2 rounded-2xl w-1/3"></div>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
            {[1, 2, 3, 4].map(i => <div key={i} className="aspect-[2/3] bg-surface-2 rounded-card"></div>)}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pt-24 pb-16 px-4 max-w-7xl mx-auto space-y-12">
      <SEO 
        title={query ? `Search: ${query}` : PAGE_META.SEARCH.TITLE} 
        description={query ? `Search results for ${query} on ${SITE_CONFIG.name}.` : PAGE_META.SEARCH.DESCRIPTION} 
      />
      
      {}
      <div className="space-y-4">
        <h1 className="text-2xl sm:text-3xl font-semibold text-ink">
          Search results for "<span className="text-accent-pink">{query}</span>"
        </h1>
        <p className="text-sm text-muted">
          We found {results.movies.length} movies and {results.theatres.length} theatres matching your query.
        </p>
      </div>

      {}
      <AnimatePresence mode="wait">
        {results.movies.length > 0 && (
          <motion.section 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-8"
          >
            <div className="flex items-center justify-between border-b border-line pb-4">
              <h2 className="text-xl font-semibold text-ink flex items-center gap-3">
                Movies <span className="text-sm bg-accent-pink/20 text-accent-pink px-3 py-1 rounded-full">{results.movies.length}</span>
              </h2>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 sm:gap-6">
              {results.movies.map((movie) => (
                <motion.div
                  key={movie._id}
                  whileHover={{ y: -10 }}
                  className="group relative"
                >
                  <Link to={`/movie/${movie._id}`}>
                    <div className="relative aspect-[2/3] rounded-card overflow-hidden shadow-2xl border border-line">
                      <img src={movie.posterUrl} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500" alt={movie.title} />
                      
                      {}
                      <div className="absolute top-4 left-4 flex gap-2 z-20">
                        {movie.isInterested && (
                          <div className="bg-accent-pink/90 backdrop-blur-md p-1.5 rounded-lg shadow-lg">
                            <Heart size={14} fill="white" className="text-white" />
                          </div>
                        )}
                        {movie.isWatchlisted && (
                          <div className="bg-accent-blue/90 backdrop-blur-md p-1.5 rounded-lg shadow-lg">
                            <BookmarkCheck size={14} fill="white" className="text-white" />
                          </div>
                        )}
                      </div>

                      <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
                      
                      {}
                      <div className="absolute top-4 right-4 bg-black/60 backdrop-blur-md border border-line px-2 py-1 rounded-lg flex items-center gap-1.5 z-10">
                        {movie.showStatus === 'upcoming' ? (
                          <>
                            <Star size={12} className="text-accent-blue" fill="currentColor" />
                            <span className="text-xs font-bold text-white">{formatInterestCount(movie.interestedUsers?.length || 0)} Likes</span>
                          </>
                        ) : (
                          <>
                            <Star size={12} className="text-yellow-400 fill-yellow-400" />
                            <span className="text-xs font-bold text-white">{movie.rating || 'N/A'}</span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="mt-4 space-y-1">
                      <h3 className="font-bold text-white truncate group-hover:text-accent-pink transition-colors">{movie.title}</h3>
                      <div className="flex items-center gap-2 text-xs font-bold text-muted">
                        <span>{movie.certification}</span>
                        <span>•</span>
                        <span className="text-accent-blue">{movie.language}</span>
                      </div>
                    </div>
                  </Link>
                </motion.div>
              ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {}
      <AnimatePresence mode="wait">
        {results.theatres.length > 0 && (
          <motion.section 
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-8"
          >
            <div className="flex items-center justify-between border-b border-line pb-4">
              <h2 className="text-xl font-semibold text-ink flex items-center gap-3">
                Theatres <span className="text-sm bg-accent-blue/20 text-accent-blue px-3 py-1 rounded-full">{results.theatres.length}</span>
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {results.theatres.map((theatre) => (
                <motion.div
                  key={theatre._id}
                  whileHover={{ x: 10 }}
                  className="bg-surface border border-line rounded-card p-5 flex items-center justify-between gap-4 group hover:bg-surface-2 transition-all"
                >
                  <div className="space-y-2">
                    <h3 className="text-lg font-semibold text-ink group-hover:text-accent-blue transition-colors">{theatre.name}</h3>
                    <div className="flex items-center gap-3 text-sm text-muted font-medium">
                      <MapPin size={14} className="text-accent-pink" />
                      {theatre.address}, {theatre.city}
                    </div>
                  </div>
                  <ChevronRight size={24} className="text-muted group-hover:text-ink group-hover:translate-x-1 transition-all" />
                </motion.div>
              ))}
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {}
      {!loading && results.movies.length === 0 && results.theatres.length === 0 && (
        <div className="min-h-[50vh] flex flex-col items-center justify-center space-y-6 text-center">
          <div className="w-24 h-24 bg-surface-2 rounded-full flex items-center justify-center">
            <SearchIcon size={40} className="text-muted" />
          </div>
          <div className="space-y-2">
            <h3 className="text-xl font-semibold text-ink text-muted">No matches found...</h3>
            <p className="text-muted font-medium">Try searching for something else, like "Batman" or "Mumbai"</p>
          </div>
          <Link to="/" className="text-accent-pink font-bold hover:underline underline-offset-8">Go back home</Link>
        </div>
      )}

    </div>
  );
};

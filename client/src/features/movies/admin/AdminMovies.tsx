import React, { useState } from 'react';
import { moviesApi } from '../../../services/api/index.js';
import { Plus, Trash2, Calendar, Clock, Edit2 } from 'lucide-react';
import { SEO } from '../../../components/common/SEO.js';
import { PAGE_SIZE } from '../../../constants/pagination.js';
import { useQuery } from '@tanstack/react-query';
import { useDebounce } from '../../../hooks/useDebounce.js';
import { toast } from '../../../utils/toast.js';
import { confirmDialog } from '../../../utils/confirm.js';
import { PageHeader, Button, Field, Input, Dropdown, QueryState, Badge, Modal, SearchInput, Pager } from '../../../components/ui/index.js';

const STATUS_OPTIONS = [
  { value: 'now-showing', label: 'Now showing' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'archived', label: 'Archived' },
];

const INITIAL_MOVIE = {
  title: '',
  duration: 120,
  language: 'English',
  posterUrl: '',
  showStatus: 'upcoming',
  certification: 'UA',
  genres: ['Action'],
};

type MovieForm = typeof INITIAL_MOVIE;

export const AdminMovies = () => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const debouncedQuery = useDebounce(searchQuery, 300);

  const { data, isLoading: loading, error, refetch } = useQuery({
    queryKey: ['admin', 'movies', debouncedQuery, page],
    queryFn: () => moviesApi.list({ q: debouncedQuery, page, limit: PAGE_SIZE.MOVIES }),
  });

  const movies = data?.movies || [];
  const totalPages = data?.pagination?.totalPages || 1;

  const [newMovie, setNewMovie] = useState<MovieForm>(INITIAL_MOVIE);

  const openCreate = () => { setEditingId(null); setNewMovie(INITIAL_MOVIE); setShowAddModal(true); };
  const openEdit = (m: any) => {
    setEditingId(m._id);
    setNewMovie({
      title: m.title ?? '',
      duration: Number(m.duration) || 0,
      language: m.language ?? '',
      posterUrl: m.posterUrl ?? '',
      showStatus: m.showStatus ?? 'upcoming',
      certification: m.certification ?? 'UA',
      genres: Array.isArray(m.genres) ? m.genres : [],
    });
    setShowAddModal(true);
  };
  const closeModal = () => { if (!saving) setShowAddModal(false); };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      if (editingId) await moviesApi.update(editingId, newMovie as any);
      else await moviesApi.create(newMovie as any);
      toast.success(editingId ? 'Movie updated' : 'Movie added');
      setShowAddModal(false);
      setNewMovie(INITIAL_MOVIE);
      void refetch();
    } catch {
      toast.error(editingId ? 'Failed to update movie' : 'Failed to add movie');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (m: any) => {
    const ok = await confirmDialog({
      title: `Delete “${m.title}”?`,
      message: 'The movie will be removed from the catalogue. This cannot be undone.',
      confirmText: 'Delete',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await moviesApi.delete(m._id);
      toast.success('Movie deleted');
      if (movies.length === 1 && page > 1) setPage(page - 1);
      else void refetch();
    } catch {
      toast.error('Failed to delete movie');
    }
  };

  return (
    <>
      <SEO title="Manage Movies" description="Admin movie management dashboard. Add, edit, or remove movies from the platform." />
      <PageHeader
        title="Movies"
        description="Add and manage the movies listed on the platform."
        actions={<Button onClick={openCreate}><Plus className="h-4 w-4" /> Add movie</Button>}
      />

      <SearchInput
        className="mb-6 sm:max-w-xs"
        placeholder="Search movies"
        value={searchQuery}
        onChange={(v) => { setSearchQuery(v); setPage(1); }}
      />

      <QueryState
        isLoading={loading}
        error={error}
        isEmpty={movies.length === 0}
        emptyText="No movies found"
        emptyDescription="Try a different search or add one."
        onRetry={() => void refetch()}
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {movies.map((movie) => (
            <article key={movie._id} className="flex gap-4 rounded-card border border-line bg-surface p-4">
              <div className="aspect-[2/3] w-20 shrink-0 overflow-hidden rounded-ui border border-line bg-surface-2">
                {movie.posterUrl && <img src={movie.posterUrl} alt="" className="h-full w-full object-cover" loading="lazy" />}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <h3 className="line-clamp-2 text-sm font-semibold text-ink">{movie.title}</h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <Badge value={movie.showStatus ?? 'draft'} />
                  {movie.certification && <span>{movie.certification}</span>}
                  {movie.language && <span>{movie.language}</span>}
                </div>
                <div className="flex flex-wrap gap-3 text-xs text-muted">
                  <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" aria-hidden /> {movie.duration} min</span>
                  <span className="flex items-center gap-1"><Calendar className="h-3.5 w-3.5" aria-hidden /> {movie.releaseDate ? new Date(movie.releaseDate).getFullYear() : '—'}</span>
                </div>
                <div className="mt-auto flex items-center gap-2 pt-1">
                  <Button variant="secondary" size="sm" onClick={() => openEdit(movie)}><Edit2 className="h-4 w-4" aria-hidden /> Edit</Button>
                  <Button variant="ghost" size="sm" aria-label={`Delete ${movie.title}`} className="text-rose-400 hover:text-rose-300" onClick={() => void handleDelete(movie)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
        <Pager page={page} totalPages={totalPages} onChange={setPage} />
      </QueryState>

      <Modal
        open={showAddModal}
        onClose={closeModal}
        title={editingId ? 'Edit movie' : 'Add a movie'}
        description={editingId ? 'Changes apply to the public listing right away.' : 'It will appear in the catalogue once saved.'}
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={closeModal} disabled={saving}>Cancel</Button>
            <Button type="submit" form="add-movie-form" loading={saving}>{editingId ? 'Save changes' : 'Add movie'}</Button>
          </>
        }
      >
        <form id="add-movie-form" onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Field label="Title" required>
              <Input required placeholder="e.g. Inception" value={newMovie.title} onChange={(e) => setNewMovie({ ...newMovie, title: e.target.value })} />
            </Field>
          </div>
          <Field label="Duration (minutes)" required>
            <Input required type="number" min={1} placeholder="120" value={newMovie.duration} onChange={(e) => setNewMovie({ ...newMovie, duration: Number(e.target.value) || 0 })} />
          </Field>
          <Field label="Language" required>
            <Input required placeholder="English" value={newMovie.language} onChange={(e) => setNewMovie({ ...newMovie, language: e.target.value })} />
          </Field>
          <Field label="Poster URL" required>
            <Input required type="url" placeholder="https://…" value={newMovie.posterUrl} onChange={(e) => setNewMovie({ ...newMovie, posterUrl: e.target.value })} />
          </Field>
          <Field label="Status">
            <Dropdown<string> label="Status" value={newMovie.showStatus} options={STATUS_OPTIONS} onChange={(v) => setNewMovie({ ...newMovie, showStatus: v })} />
          </Field>
        </form>
      </Modal>
    </>
  );
};

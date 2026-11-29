import { useState, useEffect } from 'react';
import { toast } from '../../../utils/toast.js';
import { confirmDialog } from '../../../utils/confirm.js';
import { Plus, Clock, Film, Trash2, Edit3, Eye, EyeOff } from 'lucide-react';
import { useOwner } from './context/OwnerContext.js';
import { ContextBar } from './components/ContextBar.js';
import { adminApi } from '../../../services/api/index.js';
import { ShowtimeForm } from './components/ShowtimeForm.js';
import { SEO } from '../../../components/common/SEO.js';
import { PageHeader, Panel, Button, Notice, QueryState } from '../../../components/ui/index.js';
import { cn } from '../../../utils/cn.js';

export const OwnerTimeline = () => {
  const { selectedTheatreId, selectedScreenId, loading } = useOwner();
  const [showtimes, setShowtimes] = useState<any[]>([]);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingShow, setEditingShow] = useState<any | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<unknown>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const fetchShowtimes = async () => {
    if (!selectedScreenId) return setShowtimes([]);
    setListLoading(true);
    setListError(null);
    try {
      const res = await adminApi.listShowtimesByScreen(selectedScreenId);
      const list = Array.isArray(res.showtimes) ? [...res.showtimes] : [];
      list.sort((a: any, b: any) => new Date(a.startTime).getTime() - new Date(b.startTime).getTime());
      setShowtimes(list);
    } catch (err) {
      setListError(err);
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    fetchShowtimes();
  }, [selectedScreenId]);

  const handleCreateShowtime = async (data: any) => {
    try {
      setError(null);
      await adminApi.createShowtime({
        ...data,
        theatreId: selectedTheatreId,
        screenId: selectedScreenId,
      });
      setShowAddForm(false);
      toast.success('Show added');
      fetchShowtimes();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to add show');
    }
  };

  const handleUpdateShowtime = async (data: any) => {
    if (!editingShow) return;
    try {
      setError(null);
      await adminApi.updateShowtime(editingShow._id, data);
      setEditingShow(null);
      toast.success('Show updated');
      fetchShowtimes();
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to update show');
    }
  };

  const handleDeleteShowtime = async (id: string) => {
    if (!(await confirmDialog({
      title: 'Delete this show?',
      message: 'Customers will no longer see it. This cannot be undone.',
      confirmText: 'Delete show',
      tone: 'danger',
    }))) return;
    try {
      await adminApi.deleteShowtime(id);
      toast.success('Show deleted');
      fetchShowtimes();
    } catch (err) {
      toast.error('Failed to delete show');
    }
  };

  const time = (d: string) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const day = (d: string) => new Date(d).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });

  return (
    <>
      <SEO title="Schedule & Showtimes" description="Manage movie showtimes, formats, and scheduling for your theatre screens." />
      <PageHeader
        title="Schedule"
        description="Plan and manage showtimes for each screen."
        actions={<Button disabled={!selectedScreenId} title={selectedScreenId ? undefined : 'Select a screen first'} onClick={() => { setEditingShow(null); setShowAddForm(true); }}><Plus className="h-4 w-4" /> Add show</Button>}
      />
      <QueryState isLoading={loading} error={null}>
        <ContextBar />

        {error && (
          <div className="mb-4">
            <Notice tone="error">
              <span className="flex items-center justify-between gap-3">
                {error}
                <button onClick={() => setError(null)} className="text-sm font-medium underline">Dismiss</button>
              </span>
            </Notice>
          </div>
        )}

        {(showAddForm || editingShow) && (
          <ShowtimeForm
            key={editingShow?._id ?? 'new'}
            mode={editingShow ? 'edit' : 'add'}
            initialData={editingShow}
            onSubmit={editingShow ? handleUpdateShowtime : handleCreateShowtime}
            onCancel={() => {
              setShowAddForm(false);
              setEditingShow(null);
              setError(null);
            }}
          />
        )}

        <Panel title="Showtimes" padded={false}>
          {listLoading || listError ? (
            <QueryState isLoading={listLoading} error={listError} onRetry={fetchShowtimes}>{null}</QueryState>
          ) : showtimes.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-5 pb-10 pt-4 text-center text-muted">
              <Clock className="h-6 w-6" />
              <p className="text-sm">{selectedScreenId ? 'No shows scheduled for this screen yet.' : 'Select a screen to see its shows.'}</p>
            </div>
          ) : (
            <ul className="divide-y divide-line border-t border-line">
              {showtimes.map((show: any, i: number) => {
                const movie = show.movieId && typeof show.movieId === 'object' ? show.movieId : null;
                const newDay = i === 0 || day(showtimes[i - 1].startTime) !== day(show.startTime);
                const isPast = new Date(show.endTime) < new Date();
                const isCurrent = new Date(show.startTime) <= new Date() && new Date(show.endTime) >= new Date();

                return (
                  <li key={show._id} className="border-b border-line last:border-b-0">
                  {newDay && <p className="bg-surface-2 px-5 py-1.5 text-xs font-medium text-muted sm:px-6">{day(show.startTime)}</p>}
                  <div
                    className={cn('flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6', isPast && 'opacity-50')}
                  >
                    <div className="flex min-w-0 items-center gap-4">
                      <span className={cn('flex h-11 w-11 shrink-0 items-center justify-center rounded-ui', isCurrent ? 'bg-emerald-500/12 text-emerald-400' : 'bg-primary/12 text-primary')}>
                        <Film className="h-5 w-5" />
                      </span>
                      <div className="min-w-0">
                        <h4 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
                          <span className="truncate">{movie?.title ?? "Untitled movie"}</span>
                          {isCurrent && <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-xs font-medium text-emerald-400">Playing now</span>}
                          {!show.isActive && <span className="rounded-full bg-ink/5 px-2 py-0.5 text-xs font-medium text-muted">Hidden</span>}
                        </h4>
                        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                          <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" /> {time(show.startTime)} – {time(show.endTime)}</span>
                          <span className="rounded-ui border border-line px-1.5 text-xs text-ink">{show.format}</span>
                          <span>{movie?.duration ? `${movie.duration} min` : null}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 self-end sm:self-auto">
                      <Button
                        variant="ghost"
                        size="sm"
                        loading={togglingId === show._id}
                        disabled={togglingId !== null}
                        onClick={async () => {
                          setTogglingId(show._id);
                          try {
                            await adminApi.updateShowtime(show._id, { isActive: !show.isActive });
                            toast.success(show.isActive ? 'Show hidden from customers' : 'Show visible to customers');
                            await fetchShowtimes();
                          } catch {
                            toast.error('Failed to update status');
                          } finally {
                            setTogglingId(null);
                          }
                        }}
                        title={show.isActive ? 'Hide show' : 'Show to customers'}
                        aria-label={show.isActive ? 'Hide show' : 'Show to customers'}
                      >
                        {show.isActive ? <Eye className="h-4 w-4 text-primary" /> : <EyeOff className="h-4 w-4" />}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditingShow(show)} title="Edit show" aria-label="Edit show">
                        <Edit3 className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeleteShowtime(show._id)}
                        title="Delete show"
                        aria-label="Delete show"
                        className="hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
      </QueryState>
    </>
  );
};

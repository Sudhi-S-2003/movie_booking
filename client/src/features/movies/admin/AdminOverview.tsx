import { useEffect, useState } from 'react';
import { statsApi, type AdminStats } from '../../../services/api/index.js';
import { usePlatformStats } from '../../../hooks/usePlatformStats.js';
import { Film, MapPin, Users, Ticket } from 'lucide-react';
import { motion } from 'framer-motion';
import { SEO } from '../../../components/common/SEO.js';
import { formatCountCompact } from '../../../utils/format.js';
import { NotificationSetup } from '../../../components/notifications/NotificationSetup.js';
import { PageHeader, Panel, StatCard, QueryState } from '../../../components/ui/index.js';

export const AdminOverview = () => {
  const { stats: platform, loading: platformLoading } = usePlatformStats();
  const [admin, setAdmin] = useState<AdminStats | null>(null);
  const [adminLoading, setAdminLoading] = useState(true);
  const [adminError, setAdminError] = useState<Error | null>(null);

  useEffect(() => {
    let alive = true;
    statsApi
      .admin()
      .then((res) => {
        if (!alive) return;
        setAdmin(res.stats);
      })
      .catch((e: unknown) => {
        console.error('[AdminOverview] admin stats failed', e);
        if (alive) setAdminError(e instanceof Error ? e : new Error("Couldn't load admin stats"));
      })
      .finally(() => {
        if (alive) setAdminLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const fmt = (n: number | undefined) => (n === undefined ? (platformLoading ? '…' : '—') : formatCountCompact(n));

  return (
    <>
      <SEO title="Admin Overview" description="View platform-wide statistics, top genres, and recent bookings." />
      <PageHeader
        title="Overview"
        description="Users, movies, theatres and bookings across the platform."
        actions={<NotificationSetup />}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Registered users" value={fmt(platform?.users)} icon={<Users className="h-4 w-4" />} />
        <StatCard label="Movies" value={fmt(platform?.movies)} icon={<Film className="h-4 w-4" />} />
        <StatCard label="Theatre partners" value={fmt(platform?.theatres)} icon={<MapPin className="h-4 w-4" />} />
        <StatCard label="Confirmed bookings" value={fmt(platform?.bookings)} icon={<Ticket className="h-4 w-4" />} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Panel title="Top genres">
          <QueryState isLoading={adminLoading} error={adminError} isEmpty={!admin || admin.topGenres.length === 0} emptyText="No genre data yet.">
            <div className="space-y-3">
              {admin?.topGenres.slice(0, 8).map((g) => {
                const max = admin.topGenres[0]?.count ?? 1;
                const pct = Math.max(6, Math.round((g.count / max) * 100));
                return (
                  <div key={g.genre} className="space-y-1.5">
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="text-ink">{g.genre}</span>
                      <span className="tabular-nums text-muted">{fmt(g.count)}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink/5">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{ duration: 0.8 }}
                        className="h-full rounded-full bg-primary/70"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </QueryState>
        </Panel>

        <Panel title="Recent bookings" description="Daily bookings and revenue">
          <QueryState isLoading={adminLoading} error={adminError} isEmpty={!admin || admin.recentBookings.length === 0} emptyText="No recent bookings.">
            <ul className="divide-y divide-line">
              {admin?.recentBookings.slice(-7).map((b) => (
                <li key={b._id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="text-muted">{b._id}</span>
                  <span className="flex items-center gap-3">
                    <span className="text-ink">{fmt(b.count)} bookings</span>
                    <span className="font-medium text-primary">₹{fmt(b.revenue)}</span>
                  </span>
                </li>
              ))}
            </ul>
          </QueryState>
        </Panel>

        <Panel title="Top movies">
          <QueryState isLoading={adminLoading} error={adminError} isEmpty={!admin || admin.topMovies.length === 0} emptyText="No movie data yet.">
            <ul className="space-y-3">
              {admin?.topMovies.slice(0, 6).map((m, i) => (
                <li key={m._id} className="flex items-center gap-3">
                  <span className="w-6 text-center text-sm font-semibold text-muted">{i + 1}</span>
                  {m.posterUrl ? (
                    <img src={m.posterUrl} className="h-14 w-10 rounded-ui object-cover" alt={m.title} />
                  ) : (
                    <div className="h-14 w-10 rounded-ui bg-surface-2" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{m.title}</p>
                    <p className="mt-0.5 text-xs text-muted">{fmt(m.bookings)} bookings</p>
                  </div>
                </li>
              ))}
            </ul>
          </QueryState>
        </Panel>
      </div>
    </>
  );
};

import { Map, MonitorPlay, Activity, CalendarClock } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useOwner } from './context/OwnerContext.js';
import { ContextBar } from './components/ContextBar.js';
import { SEO } from '../../../components/common/SEO.js';
import { NotificationSetup } from '../../../components/notifications/NotificationSetup.js';
import { statsApi } from '../../../services/api/index.js';
import { PageHeader, StatCard, QueryState } from '../../../components/ui/index.js';

export const OwnerOverview = () => {
  const { loading: contextLoading } = useOwner();

  const { data: statsRes, isLoading: statsLoading, error } = useQuery({
    queryKey: ['owner', 'stats'],
    queryFn: () => statsApi.owner(),
  });

  const stats = statsRes?.stats;

  return (
    <>
      <SEO title="Owner Overview" description="Manage your theatre chain, screens, and view operational statistics." />
      <PageHeader title="Overview" description="Your theatres, screens and shows at a glance." actions={<NotificationSetup />} />
      <ContextBar showScreenSelector={false} />
      <QueryState isLoading={contextLoading || statsLoading} error={error}>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Theatres" value={stats?.totalTheatres || 0} icon={<Map className="h-4 w-4" />} />
          <StatCard label="Screens" value={stats?.totalScreens || 0} icon={<MonitorPlay className="h-4 w-4" />} />
          <StatCard label="Active shows" value={stats?.totalShowtimes || 0} hint="Across all locations" icon={<CalendarClock className="h-4 w-4" />} />
          <StatCard label="System health" value={`${stats?.systemHealth || 100}%`} tone="good" icon={<Activity className="h-4 w-4" />} />
        </div>
      </QueryState>
    </>
  );
};

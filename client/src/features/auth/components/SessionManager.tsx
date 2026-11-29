import { useState, useEffect } from 'react';
import { Monitor, Smartphone, Shield, X, Clock, MapPin, Loader2 } from 'lucide-react';
import { toast } from '../../../utils/toast.js';
import { Badge, Button, IconButton, Notice, Skeleton } from '../../../components/ui/index.js';
import { authApi, type UserSession } from '../../../services/api/index.js';

export const SessionManager = () => {
  const [sessions, setSessions] = useState<UserSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [revoking, setRevoking] = useState<string | null>(null);
  const [loadError, setLoadError] = useState(false);

  const fetchSessions = async () => {
    setLoadError(false);
    try {
      const res = await authApi.listSessions();
      setSessions(res.sessions);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSessions();
  }, []);

  const handleRevoke = async (id: string) => {
    setRevoking(id);
    try {
      await authApi.revokeSession(id);
      setSessions((prev) => prev.filter((s) => s._id !== id));
      toast.success('Device signed out');
    } catch {
      toast.error("Couldn't sign out that device. Please try again.");
    } finally {
      setRevoking(null);
    }
  };

  const getDeviceIcon = (userAgent: string) => {
    const ua = userAgent.toLowerCase();
    if (ua.includes('mobi') || ua.includes('android') || ua.includes('iphone')) return Smartphone;
    if (ua.includes('electron') || ua.includes('postman')) return Shield;
    return Monitor;
  };

  const parseUserAgent = (ua: string) => {
    if (ua.includes('Firefox')) return 'Firefox';
    if (ua.includes('Chrome')) return 'Chrome';
    if (ua.includes('Safari')) return 'Safari';
    if (ua.includes('Edge')) return 'Edge';
    if (ua.includes('Postman')) return 'Postman';
    return 'Unknown device';
  };

  if (loading)
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading sessions">
        {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-20" />)}
      </div>
    );

  if (loadError)
    return (
      <Notice tone="error" title="Couldn't load your sessions">
        <Button size="sm" variant="secondary" onClick={() => { setLoading(true); void fetchSessions(); }}>Retry</Button>
      </Notice>
    );

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">{sessions.length} {sessions.length === 1 ? 'device' : 'devices'} signed in</p>

      <ul className="divide-y divide-line rounded-card border border-line bg-surface">
        {sessions.map((session) => {
          const Icon = getDeviceIcon(session.userAgent);
          return (
            <li key={session._id} className="flex items-center justify-between gap-3 p-4">
              <div className="flex min-w-0 items-center gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-ui bg-surface-2 text-primary">
                  <Icon className="h-5 w-5" aria-hidden />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-ink">{parseUserAgent(session.userAgent)}</span>
                    {session.isCurrent && <Badge value="info" label="This device" />}
                    <Badge value={session.isOnline ? 'active' : 'offline'} label={session.isOnline ? 'Online' : 'Offline'} />
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                    <span className="flex items-center gap-1.5"><MapPin className="h-3 w-3" aria-hidden /> {session.ip}</span>
                    <span className="flex items-center gap-1.5"><Clock className="h-3 w-3" aria-hidden /> Last active {new Date(session.lastActive).toLocaleTimeString()}</span>
                  </div>
                </div>
              </div>

              {!session.isCurrent && (
                <IconButton
                  label="Sign out this device"
                  onClick={() => handleRevoke(session._id)}
                  disabled={revoking === session._id}
                  className="hover:bg-rose-500/10 hover:text-rose-400"
                >
                  {revoking === session._id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <X className="h-4 w-4" aria-hidden />}
                </IconButton>
              )}
            </li>
          );
        })}
      </ul>

      <Notice tone="info" title="Security tip">
        <span className="inline-flex items-start gap-2"><Shield className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> If you see a device you don't recognise, sign it out and change your password.</span>
      </Notice>
    </div>
  );
};

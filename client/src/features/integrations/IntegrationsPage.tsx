import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../services/api/http.js';
import { errorMessage } from '../platform/format.js';
import { toast } from '../../utils/toast.js';
import { motion, AnimatePresence } from 'framer-motion';
import { Puzzle, Copy, Check, ShieldCheck, Zap } from 'lucide-react';
import { Badge, Button, EmptyState, Notice, PageHeader, QueryState } from '../../components/ui/index.js';
import { integrationApi, type IntegrationRecord } from '../../services/api/integration.api.js';
import { clsx } from 'clsx';

const INTEGRATIONS_KEY = ['integrations'] as const;

export const Integrations = () => {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: INTEGRATIONS_KEY, queryFn: integrationApi.list, retry: false });
  const integrations: IntegrationRecord[] = query.data ?? [];
  const loading = query.isLoading;
  // 403 = the Messaging Integrations service isn't enabled for this account.
  const loadError = query.error
    ? query.error instanceof ApiError && query.error.status === 403
      ? 'Messaging Integrations is not enabled for your account. Ask your provider to enable it, or enable it on the Services page.'
      : errorMessage(query.error, 'Could not load integrations.')
    : null;
  const [toggling, setToggling] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleToggle = async (type: string) => {
    setToggling(type);
    try {
      const updated = await integrationApi.toggle(type);
      qc.setQueryData<IntegrationRecord[]>(INTEGRATIONS_KEY, (prev = []) => {
        const index = prev.findIndex(i => i.type === type);
        if (index === -1) return [...prev, updated];
        const next = [...prev];
        next[index] = updated;
        return next;
      });
    } catch (error) {
      toast.error(errorMessage(error, 'Could not update the integration'));
    } finally {
      setToggling(null);
    }
  };

  const copyToClipboard = (text: string) => {
    void navigator.clipboard.writeText(text).catch(() => toast.error('Copy failed'));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const telinfyIntegration = integrations.find(i => i.type === 'telinfy');
  const isActive = telinfyIntegration?.isActive || false;
  const header = (
    <PageHeader
      title="Integrations"
      description="Connect your account to outside services to automate your work."
      icon={<Puzzle className="h-5 w-5" aria-hidden />}
    />
  );

  if (loading) {
    return (
      <div>
        {header}
        <QueryState isLoading error={null}>{null}</QueryState>
      </div>
    );
  }

  if (loadError) {
    return (
      <div>
        {header}
        <Notice tone="warning" title="Integrations are unavailable">{loadError}</Notice>
      </div>
    );
  }

  return (
    <div>
      {header}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className={clsx(
            'overflow-hidden rounded-card border bg-surface transition-colors',
            isActive ? 'border-primary/30' : 'border-line',
          )}
        >
          <div className="space-y-5 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-ui border border-line bg-surface-2">
                  <ShieldCheck className={clsx('h-5 w-5', isActive ? 'text-primary' : 'text-muted')} aria-hidden />
                </span>
                <h2 className="text-base font-semibold text-ink">Telinfy</h2>
              </div>
              <Badge value={isActive ? 'active' : 'disabled'} label={isActive ? 'Connected' : 'Not connected'} />
            </div>
            <p className="text-sm text-muted">
              Secure messaging and event delivery through Telinfy.
            </p>
            <Button
              variant={isActive ? 'danger' : 'primary'}
              loading={toggling === 'telinfy'}
              onClick={() => handleToggle('telinfy')}
            >
              {isActive ? 'Disconnect' : 'Connect'}
            </Button>
          </div>

          <AnimatePresence>
            {isActive && telinfyIntegration?.webhookUrl && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="border-t border-line bg-surface-2"
              >
                <div className="space-y-2 p-5 sm:p-6">
                  <p className="flex items-center gap-1.5 text-sm font-medium text-ink">
                    <Zap className="h-4 w-4 text-primary" aria-hidden />
                    Webhook address
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="min-w-0 flex-1 truncate rounded-ui border border-line bg-background px-3 py-2.5 font-mono text-xs text-ink">
                      {telinfyIntegration.webhookUrl}
                    </code>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => copyToClipboard(telinfyIntegration.webhookUrl!)}
                      aria-label="Copy webhook address"
                    >
                      {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                      {copied ? 'Copied' : 'Copy'}
                    </Button>
                  </div>
                  <p className="text-xs text-muted">
                    Every request must be signed using the signature included in this address.
                  </p>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>

        <EmptyState className="rounded-card border border-dashed border-line" icon={<Puzzle className="h-5 w-5" aria-hidden />} title="More integrations are coming soon" />
      </div>
    </div>
  );
};

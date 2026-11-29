import { useState } from 'react';
import { KeyRound, Plus, Book } from 'lucide-react';
import { SEO } from '../../components/common/SEO.js';
import { MembersPagination } from '../chat/members/MembersPagination.js';
import { useApiKeys } from './hooks/useApiKeys.js';
import { ApiKeyRow } from './ApiKeyRow.js';
import { CreateApiKeyModal } from './CreateApiKeyModal.js';
import { RevealSecretModal } from './RevealSecretModal.js';
import { ApiDocsSelectorModal } from './ApiDocsSelectorModal.js';
import { SITE_CONFIG } from '../../config/site.config.js';
import { Button, Notice, PageHeader, Panel, QueryState } from '../../components/ui/index.js';

/**
 * `/{role}/api-keys` — key management screen.
 *
 * Any authenticated user can mint, view, and revoke their own keys. The
 * raw secret is shown once via `RevealSecretModal` right after creation;
 * the list view only ever stores `keyId` + metadata.
 */
export const ApiKeysPage = () => {

  const {
    keys, pagination, loading, error,
    lastCreated, clearLastCreated,
    goToPage, create, revoke,
  } = useApiKeys();

  const [createOpen, setCreateOpen] = useState(false);
  const [selectorOpen, setSelectorOpen] = useState(false);

  return (
    <>
      <div>
        <PageHeader
          title="API keys"
          description="Keys that let your own apps and servers use your account securely."
          icon={<KeyRound className="h-5 w-5" aria-hidden />}
          actions={
            <>
              <Button variant="secondary" onClick={() => setSelectorOpen(true)}>
                <Book className="h-4 w-4" aria-hidden /> API docs
              </Button>
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" aria-hidden /> New key
              </Button>
            </>
          }
        />
        <SEO title="API keys" description={`Manage your API credentials for programmatic access to ${SITE_CONFIG.name} services.`} />
        <Panel
          padded={false}
          title={`Your keys (${pagination.total})`}
          description="For your security, a key's secret is shown only once, when you create it."
        >
          {error && <div className="px-5 pb-4 sm:px-6"><Notice tone="error">{error}</Notice></div>}
          <QueryState
            isLoading={loading}
            error={null}
            isEmpty={keys.length === 0}
            emptyText="You have no API keys yet. Create one to connect your apps."
          >
            <ul className="divide-y divide-line border-t border-line">
              {keys.map((k) => <ApiKeyRow key={k._id} apiKey={k} onRevoke={revoke} />)}
            </ul>
          </QueryState>

          {pagination.totalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-line px-5 py-4 sm:px-6">
              <p className="text-xs text-muted">
                Showing {keys.length} of {pagination.total}
              </p>
              <MembersPagination
                page={pagination.page}
                totalPages={pagination.totalPages}
                disabled={loading}
                onChange={goToPage}
                size="lg"
              />
            </div>
          )}
        </Panel>
      </div>

      <CreateApiKeyModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={async (body) => { await create(body); }}
      />

      <RevealSecretModal
        created={lastCreated}
        onClose={clearLastCreated}
      />

      <ApiDocsSelectorModal
        open={selectorOpen}
        onClose={() => setSelectorOpen(false)}
      />
    </>
  );
};

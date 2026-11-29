import { memo, useState } from 'react';
import { Link2, Plus } from 'lucide-react';
import { MembersPagination } from '../members/MembersPagination.js';
import { InviteRow } from './InviteRow.js';
import { Button, DataTable, Field, Input, Notice, QueryState, Select } from '../../../components/ui/index.js';
import { useConversationInvites } from './hooks/useConversationInvites.js';

interface ManageInvitesPanelProps {
  conversationId: string;
}

const EXPIRY_PRESETS: Array<{ label: string; ms: number | null }> = [
  { label: 'Never', ms: null },
  { label: '1 hour', ms: 60 * 60 * 1000 },
  { label: '1 day', ms: 24 * 60 * 60 * 1000 },
  { label: '7 days', ms: 7 * 24 * 60 * 60 * 1000 },
  { label: '30 days', ms: 30 * 24 * 60 * 60 * 1000 },
];

/**
 * Collapsible panel for the chat owner to create/revoke invite links.
 * Embedded in the members page; lazy-initializes the hook only when
 * the panel is opened so listing invites isn't part of the critical
 * path for non-managing visitors.
 */
export const ManageInvitesPanel = memo(({ conversationId }: ManageInvitesPanelProps) => {
  const [expiryMs, setExpiryMs] = useState<number | null>(7 * 24 * 60 * 60 * 1000);
  const [maxUses, setMaxUses] = useState<string>('');
  const [creating, setCreating] = useState(false);

  const invites = useConversationInvites(conversationId);

  const handleCreate = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const parsedMax = maxUses.trim() ? Number(maxUses) : NaN;
      await invites.create({
        ...(expiryMs !== null && { expiresInMs: expiryMs }),
        ...(Number.isFinite(parsedMax) && parsedMax > 0 && { maxUses: Math.floor(parsedMax) }),
      });
      setMaxUses('');
    } finally {
      setCreating(false);
    }
  };

  const expiryIndex = Math.max(0, EXPIRY_PRESETS.findIndex((p) => p.ms === expiryMs));

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-2 text-base font-semibold text-ink">
        <Link2 className="h-4 w-4 text-muted" aria-hidden /> Invite links
      </div>

      {/* Creator form */}
      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label="Expires after">
          <Select
            value={String(expiryIndex)}
            onChange={(e) => setExpiryMs(EXPIRY_PRESETS[Number(e.target.value)]?.ms ?? null)}
          >
            {EXPIRY_PRESETS.map((p, i) => (
              <option key={p.label} value={i}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Maximum uses">
          <Input
            value={maxUses}
            onChange={(e) => setMaxUses(e.target.value.replace(/[^0-9]/g, ''))}
            placeholder="Unlimited"
            inputMode="numeric"
          />
        </Field>

        <Button onClick={() => void handleCreate()} disabled={creating} loading={creating}>
          <Plus className="h-4 w-4" /> {creating ? 'Creating…' : 'Create link'}
        </Button>
      </div>

      {invites.error && <Notice tone="error">{invites.error}</Notice>}

      {/* List */}
      <QueryState
        isLoading={invites.loading && invites.invites.length === 0}
        error={null}
        isEmpty={invites.invites.length === 0}
        emptyText="No invite links yet — create one above to share this group."
      >
        <DataTable>
          <thead>
            <tr>
              <th>Link</th>
              <th>Status</th>
              <th>Uses</th>
              <th>Expires</th>
              <th className="text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {invites.invites.map((inv) => (
              <InviteRow key={inv._id} invite={inv} onRevoke={invites.revoke} />
            ))}
          </tbody>
        </DataTable>
      </QueryState>

      {invites.pagination.totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm text-muted">{invites.pagination.total} links in total</p>
          <MembersPagination
            page={invites.pagination.page}
            totalPages={invites.pagination.totalPages}
            disabled={invites.loading}
            onChange={invites.goToPage}
            size="sm"
          />
        </div>
      )}
    </div>
  );
});

ManageInvitesPanel.displayName = 'ManageInvitesPanel';

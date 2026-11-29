import React, { useState, useEffect } from 'react';
import { Fingerprint, Plus, Trash2, Key } from 'lucide-react';
import { confirmDialog } from '../../../utils/confirm.js';
import { Button, EmptyState, Field, IconButton, Input, Notice, Panel, Skeleton } from '../../../components/ui/index.js';
import { useSecurityStore } from '../../../store/securityStore.js';

export const PasskeyManager: React.FC = () => {
  const {
    passkeys,
    loading,
    error,
    success,
    fetchPasskeys,
    addPasskey,
    deletePasskey,
    clearMessages,
  } = useSecurityStore();

  const [newPasskeyName, setNewPasskeyName] = useState('');
  const [passkeyModalOpen, setPasskeyModalOpen] = useState(false);

  useEffect(() => {
    fetchPasskeys();
    return () => {
      clearMessages();
    };
  }, []);

  const handleAddPasskey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPasskeyName.trim()) return;

    try {
      await addPasskey(newPasskeyName);
      setNewPasskeyName('');
      setPasskeyModalOpen(false);
    } catch (err) {
      // Error is set in the Zustand store and rendered below
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!(await confirmDialog({ title: `Remove "${name}"?`, message: 'You will no longer be able to sign in with this passkey.', tone: 'danger', confirmText: 'Remove passkey' }))) return;
    void deletePasskey(id);
  };

  return (
    <Panel
      title={<span className="flex items-center gap-2"><Fingerprint className="h-4 w-4 text-primary" aria-hidden /> Passkeys</span>}
      description="Sign in with your fingerprint, face or a security key instead of a password."
      actions={
        !passkeyModalOpen && (
          <Button size="sm" variant="secondary" onClick={() => { clearMessages(); setPasskeyModalOpen(true); }}>
            <Plus className="h-4 w-4" aria-hidden /> Add passkey
          </Button>
        )
      }
    >
      <div className="space-y-4">
        {success && <Notice tone="success">{success}</Notice>}
        {error && <Notice tone="error">{error}</Notice>}

        {passkeyModalOpen && (
          <form onSubmit={handleAddPasskey} className="space-y-4 rounded-card border border-line bg-surface-2/60 p-4">
            <Field label="Device name" hint="A name to help you recognise this passkey later." required>
              <Input
                type="text"
                placeholder="e.g. My Touch ID MacBook"
                value={newPasskeyName}
                onChange={(e) => setNewPasskeyName(e.target.value)}
                required
                autoFocus
              />
            </Field>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => { setPasskeyModalOpen(false); setNewPasskeyName(''); clearMessages(); }}>
                Cancel
              </Button>
              <Button type="submit" loading={loading} disabled={!newPasskeyName.trim()}>Add passkey</Button>
            </div>
          </form>
        )}

        {loading && passkeys.length === 0 ? (
          <div className="space-y-2">{Array.from({ length: 2 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>
        ) : passkeys.length === 0 ? (
          <EmptyState
            icon={<Key className="h-5 w-5" aria-hidden />}
            title="No passkeys yet"
            description="Add one to sign in without typing your password."
          />
        ) : (
          <ul className="divide-y divide-line">
            {passkeys.map((pk) => (
              <li key={pk._id} className="flex items-center justify-between gap-3 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-ui bg-primary/10 text-primary">
                    <Fingerprint className="h-5 w-5" aria-hidden />
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{pk.friendlyName}</p>
                    <p className="text-xs text-muted">
                      Added {new Date(pk.createdAt).toLocaleDateString()} · {pk.deviceType === 'multiDevice' ? 'Synced across devices' : 'This device only'}
                    </p>
                  </div>
                </div>
                <IconButton label={`Remove ${pk.friendlyName}`} disabled={loading} onClick={() => void handleDelete(pk._id, pk.friendlyName)} className="hover:bg-rose-500/10 hover:text-rose-400">
                  <Trash2 className="h-4 w-4" aria-hidden />
                </IconButton>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Panel>
  );
};
export default PasskeyManager;

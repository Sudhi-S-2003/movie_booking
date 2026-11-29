import React, { useState, useEffect } from 'react';
import { GitCommit, FilePlus, FileEdit, FileMinus, Folder, FolderPlus } from 'lucide-react';
import { generateDefaultCommitMessage } from '../../../../utils/commitMessage.js';
import { Modal, Button, Field, Textarea } from '../../../../components/ui/index.js';

interface CommitModalProps {
  open: boolean;
  onClose: () => void;
  uncommittedChanges: Record<string, { type: 'add' | 'modify' | 'delete' | 'create-folder' | 'delete-folder'; content?: string }>;
  onConfirm: (message: string) => Promise<boolean>;
  isSaving: boolean;
}

export const CommitModal: React.FC<CommitModalProps> = ({
  open,
  onClose,
  uncommittedChanges,
  onConfirm,
  isSaving
}) => {
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Pre-fill default commit message when modal opens
  useEffect(() => {
    if (open) {
      setMessage(generateDefaultCommitMessage(uncommittedChanges));
      setError(null);
    }
  }, [open, uncommittedChanges]);

  const changesList = Object.keys(uncommittedChanges).map(path => ({
    path,
    type: uncommittedChanges[path]!.type
  })).sort((a, b) => a.path.localeCompare(b.path));

  const handleSubmit = async () => {
    const trimmed = message.trim();
    if (!trimmed) {
      setError('Commit message is required');
      return;
    }
    if (trimmed.length > 100) {
      setError('Commit message must be under 100 characters');
      return;
    }

    setError(null);
    const success = await onConfirm(trimmed);
    if (success) {
      setMessage('');
      onClose();
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Commit your changes"
      dismissible={!isSaving}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} loading={isSaving}>
            <GitCommit size={14} />
            {isSaving ? 'Committing…' : 'Commit changes'}
          </Button>
        </>
      }
    >
            <div className="space-y-5">
              {/* Message Input */}
              <Field label="Commit message" {...(error ? { error } : {})}>
                <Textarea
                  autoFocus
                  rows={2}
                  value={message}
                  onChange={(e) => {
                    setMessage(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="e.g. Fix syntax error in main router"
                  className="min-h-0 resize-none"
                />
              </Field>

              {/* Staged Changes List */}
              <div className="space-y-2">
                <p className="text-sm font-medium text-ink">
                  Files to commit ({changesList.length})
                </p>

                <div className="border border-line bg-background/40 rounded-xl max-h-[220px] overflow-y-auto custom-scrollbar p-2 divide-y divide-line">
                   {changesList.map(item => {
                    let Icon = FileEdit;
                    let iconColor = 'text-amber-400';
                    let pathStyle = 'text-ink';
                    let statusLabel = 'modified';
                    let badgeBg = 'bg-amber-400/10 text-amber-400 border-amber-400/20';

                    if (item.type === 'add') {
                      Icon = FilePlus;
                      iconColor = 'text-emerald-400';
                      pathStyle = 'text-ink';
                      statusLabel = 'added';
                      badgeBg = 'bg-emerald-400/10 text-emerald-400 border-emerald-400/20';
                    } else if (item.type === 'delete') {
                      Icon = FileMinus;
                      iconColor = 'text-rose-400';
                      pathStyle = 'text-muted line-through';
                      statusLabel = 'deleted';
                      badgeBg = 'bg-rose-400/10 text-rose-400 border-rose-400/20';
                    } else if (item.type === 'create-folder') {
                      Icon = FolderPlus;
                      iconColor = 'text-emerald-400';
                      pathStyle = 'text-ink';
                      statusLabel = 'new folder';
                      badgeBg = 'bg-emerald-400/10 text-emerald-400 border-emerald-400/20';
                    } else if (item.type === 'delete-folder') {
                      Icon = Folder;
                      iconColor = 'text-rose-400';
                      pathStyle = 'text-muted line-through';
                      statusLabel = 'deleted folder';
                      badgeBg = 'bg-rose-400/10 text-rose-400 border-rose-400/20';
                    }

                    return (
                      <div key={item.path} className="flex items-center justify-between py-2 px-2 hover:bg-background/10">
                        <div className="flex items-center gap-2 min-w-0 pr-2">
                          <Icon size={12} className={iconColor} />
                          <span className={`text-xs font-mono truncate ${pathStyle}`}>
                            {item.path}
                          </span>
                        </div>
                        <span className={`text-xs font-semibold px-1.5 py-0.5 border rounded-md ${badgeBg}`}>
                          {statusLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
    </Modal>
  );
};

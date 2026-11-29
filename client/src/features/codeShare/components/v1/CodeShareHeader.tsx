import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Code2, Share2, Copy, Check, Maximize2, Minimize2, Edit3, Save, X, Lock } from 'lucide-react';
import { Button, IconButton } from '../../../../components/ui/index.js';

interface CodeShareHeaderProps {
  title?: string;
  createdAt?: string;
  fullCode: string;
  isEditing: boolean;
  onToggleEdit: () => void;
  onSave: () => void;
  isSaving: boolean;
  uploadProgress: number;
  copied: boolean;
  onCopy: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
}

export const CodeShareHeader: React.FC<CodeShareHeaderProps> = ({
  title,
  createdAt,
  isEditing,
  onToggleEdit,
  onSave,
  isSaving,
  uploadProgress,
  copied,
  onCopy,
  isFullscreen,
  onToggleFullscreen,
}) => {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-background/80 backdrop-blur-md transition-all duration-300">
      <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-6 min-w-0">
          {/* macOS window controls */}
          <div className="hidden sm:flex gap-2">
            <div className="w-3 h-3 rounded-full bg-surface-2 border border-line" />
            <div className="w-3 h-3 rounded-full bg-surface-2 border border-line" />
            <div className="w-3 h-3 rounded-full bg-surface-2 border border-line" />
          </div>

          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-background rounded-lg border border-line">
              <Code2 className="text-muted" size={14} />
            </div>
            <div className="flex flex-col min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-medium truncate text-ink">{title || 'Untitled snippet'}</h1>
                <Lock size={12} className="text-muted" />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted font-normal">
                  {createdAt
                    ? new Date(createdAt).toLocaleDateString(undefined, {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })
                    : 'Loading…'}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <AnimatePresence mode="wait">
            {isEditing ? (
              <motion.div
                key="edit-actions"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                className="flex items-center gap-2"
              >
                <Button variant="secondary" size="sm" onClick={onToggleEdit} disabled={isSaving}>
                  <X size={14} />
                  Cancel
                </Button>

                <Button size="sm" onClick={onSave} loading={isSaving}>
                  <Save size={14} />
                  {isSaving ? 'Saving…' : 'Save'}
                </Button>
              </motion.div>
            ) : (
              <motion.button
                key="read-actions"
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.95 }}
                onClick={onToggleEdit}
                className="flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium bg-background text-muted hover:text-ink border border-line hover:border-primary/40 transition-all"
              >
                <Edit3 size={14} />
                <span>Edit</span>
              </motion.button>
            )}
          </AnimatePresence>

          <div className="w-[1px] h-4 bg-surface-2 mx-1" />

          <Button variant="secondary" size="sm" onClick={onCopy} disabled={isEditing}>
            {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            {copied ? 'Copied' : 'Copy'}
          </Button>

          <IconButton
            label={isFullscreen ? 'Exit full screen' : 'Full screen'}
            variant="secondary"
            size="sm"
            onClick={onToggleFullscreen}
          >
            {isFullscreen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </IconButton>

          <IconButton label="Share" variant="secondary" size="sm" className="hidden sm:inline-flex">
            <Share2 size={16} />
          </IconButton>
        </div>
      </div>

      {/* Progress Indicator */}
      <AnimatePresence>
        {isSaving && (
          <motion.div
            initial={{ scaleX: 0 }}
            animate={{ scaleX: uploadProgress / 100 }}
            exit={{ opacity: 0 }}
            className="absolute bottom-[-1px] left-0 w-full h-[2px] bg-primary origin-left"
          />
        )}
      </AnimatePresence>
    </header>
  );
};

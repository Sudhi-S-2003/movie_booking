import React from 'react';
import { Save, Clock, CheckCircle2, XCircle } from 'lucide-react';
import { motion } from 'framer-motion';
import { useOwner } from '../context/OwnerContext.js';
import { Dropdown, Field } from '../../../../components/ui/index.js';

interface ContextBarProps {
  showScreenSelector?: boolean;
  onSaveLayout?: () => void;
  saveStatus?: 'idle' | 'saving' | 'success' | 'error';
}

export const ContextBar: React.FC<ContextBarProps> = ({ showScreenSelector = true, onSaveLayout, saveStatus = 'idle' }) => {
  const {
    theatres,
    screens,
    selectedTheatreId,
    selectedScreenId,
    setSelectedTheatreId,
    setSelectedScreenId,
    searchTheatres,
    isSearchingTheatres,
  } = useOwner();

  return (
    <div className="mb-6 flex flex-col items-stretch gap-4 rounded-card border border-line bg-surface p-4 sm:p-5 lg:flex-row lg:items-center">
      <div className="flex flex-1 flex-col gap-4 md:flex-row">
        <Field label="Theatre" className="min-w-0 flex-1">
          <Dropdown<string>
            label="Theatre"
            placeholder="Select a theatre"
            options={theatres.map((t) => ({ value: t._id, label: t.name }))}
            value={selectedTheatreId || null}
            onChange={setSelectedTheatreId}
            searchable
            onSearch={searchTheatres}
            loading={isSearchingTheatres}
          />
        </Field>

        {showScreenSelector && (
          <Field label="Screen" className="min-w-0 flex-1">
            <Dropdown<string>
              label="Screen"
              placeholder="Select a screen"
              options={screens.map((s) => ({ value: s._id, label: s.name }))}
              value={selectedScreenId || null}
              onChange={setSelectedScreenId}
              searchable
            />
          </Field>
        )}
      </div>

      {onSaveLayout && (
        <motion.button
          layout
          onClick={onSaveLayout}
          disabled={!selectedScreenId || saveStatus === 'saving'}
          className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-ui px-4 text-sm font-medium transition-colors ${
            saveStatus === 'success'
              ? 'bg-emerald-600 text-white'
              : saveStatus === 'error'
                ? 'bg-rose-600 text-white'
                : 'bg-button text-button-fg hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50'
          }`}
        >
          {saveStatus === 'saving' ? (
            <>
              <Clock size={16} className="animate-spin" /> Saving…
            </>
          ) : saveStatus === 'success' ? (
            <>
              <CheckCircle2 size={16} /> Layout saved
            </>
          ) : saveStatus === 'error' ? (
            <>
              <XCircle size={16} /> Couldn&apos;t save
            </>
          ) : (
            <>
              <Save size={16} /> Save layout
            </>
          )}
        </motion.button>
      )}
    </div>
  );
};

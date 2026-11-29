import React, { useState } from 'react';
import { ShowFormat } from '../../../../constants/enums.js';
import { useOwner } from '../context/OwnerContext.js';
import { Button, Dropdown, Field, Input, Modal } from '../../../../components/ui/index.js';

const toLocalInput = (d: Date) => {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

interface ShowtimeFormProps {
  initialData?: {
    _id?: string;
    movieId: any;
    startTime: string;
    format: ShowFormat;
  };
  mode: 'add' | 'edit';
  onSubmit: (data: any) => Promise<void>;
  onCancel: () => void;
}

export const ShowtimeForm: React.FC<ShowtimeFormProps> = ({
  initialData,
  mode,
  onSubmit,
  onCancel,
}) => {
  const { movies, searchMovies, isSearchingMovies } = useOwner();
  const [formData, setFormData] = useState({
    movieId: initialData?.movieId?._id || initialData?.movieId || '',
    // datetime-local expects local wall-clock time; toISOString() would shift it to UTC on edit.
    startTime: initialData?.startTime ? toLocalInput(new Date(initialData.startTime)) : '',
    format: initialData?.format || ShowFormat.TWO_D,
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.movieId) { setFormError('Choose a movie.'); return; }
    if (!formData.startTime) { setFormError('Pick a start time.'); return; }
    if (mode === 'add' && new Date(formData.startTime).getTime() < Date.now()) { setFormError('Start time must be in the future.'); return; }
    setFormError(null);

    setIsSubmitting(true);
    try {
      await onSubmit(formData);
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatOptions = Object.values(ShowFormat).map((f) => ({ value: f, label: f }));

  return (
    <Modal
      open
      onClose={onCancel}
      dismissible={!isSubmitting}
      title={mode === 'edit' ? 'Edit show' : 'Add a show'}
      description="Pick a movie, start time and format."
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={isSubmitting}>Cancel</Button>
          <Button type="submit" form="showtime-form" loading={isSubmitting}>
            {isSubmitting ? 'Saving…' : mode === 'edit' ? 'Save changes' : 'Add show'}
          </Button>
        </>
      }
    >
      <form id="showtime-form" onSubmit={handleSubmit} className="space-y-4">
        {formError && <p role="alert" className="text-sm text-rose-400">{formError}</p>}
        <Field label="Movie">
          <Dropdown<string>
            label="Movie"
            placeholder="Choose a movie"
            options={movies.map((m: { _id: string; title: string }) => ({ value: m._id, label: m.title }))}
            value={formData.movieId || null}
            onChange={(id) => setFormData({ ...formData, movieId: id })}
            searchable
            onSearch={searchMovies}
            loading={isSearchingMovies}
          />
        </Field>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Start time" required>
            <Input
              type="datetime-local"
              {...(mode === 'add' ? { min: toLocalInput(new Date()) } : {})}
              value={formData.startTime}
              onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
              required
            />
          </Field>
          <Field label="Format">
            <Dropdown<ShowFormat>
              label="Format"
              value={formData.format}
              options={formatOptions}
              onChange={(v) => setFormData({ ...formData, format: v })}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
};

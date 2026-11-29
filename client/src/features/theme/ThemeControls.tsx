import { useRef, useState, type ReactNode } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { cn } from '../../utils/cn.js';
import { Button, Field, SegmentedControl } from '../../components/ui/index.js';

/** Colour picker + hex input. */
export const ColorField = ({ label, hint, value, onChange }: { label: string; hint?: string; value: string; onChange: (v: string) => void }) => {
  const [text, setText] = useState(value);
  const [prev, setPrev] = useState(value);
  if (value !== prev) { setPrev(value); setText(value); }
  return (
    <div className="flex items-center gap-3">
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        className="h-10 w-10 shrink-0 cursor-pointer rounded-ui border border-line bg-transparent p-0.5"
      />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-ink/90">{label}</p>
        {hint && <p className="truncate text-xs text-muted">{hint}</p>}
      </div>
      <input
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) onChange(e.target.value.toLowerCase());
        }}
        onBlur={() => setText(value)}
        maxLength={7}
        aria-label={`${label} hex value`}
        className="w-24 rounded-ui border border-line bg-background/60 px-2 py-1.5 font-mono text-xs text-ink focus:border-primary focus:outline-none"
      />
    </div>
  );
};

/** Segmented choice between a few named options. */
export function OptionGroup<T extends string | number>({ label, hint, value, options, onChange }: {
  label: string; hint?: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium text-ink/90">{label}</p>
      <SegmentedControl<T> label={label} size="sm" value={value} onChange={onChange} options={options} />
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

const ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,image/x-icon,image/vnd.microsoft.icon';

/** Image upload stored as a data URL (validated again by the server). */
export const ImageField = ({ label, hint, value, maxKb, onChange, preview = 'wide' }: {
  label: string; hint?: string; value: string; maxKb: number; onChange: (v: string) => void; preview?: 'wide' | 'square';
}) => {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');

  const pick = (file: File | undefined) => {
    setError('');
    if (!file) return;
    if (!ACCEPT.split(',').includes(file.type)) return setError('Choose a PNG, JPG, WEBP, GIF, SVG or ICO file.');
    if (file.size > maxKb * 1024) return setError(`This file is ${Math.round(file.size / 1024)} KB. The limit is ${maxKb} KB.`);
    const reader = new FileReader();
    reader.onload = () => onChange(String(reader.result));
    reader.onerror = () => setError('Could not read this file.');
    reader.readAsDataURL(file);
  };

  return (
    <Field label={label} {...(error ? { error } : hint ? { hint } : {})}>
      <div className="flex items-center gap-3">
        <div className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-ui border border-dashed border-line bg-background/60', preview === 'square' ? 'h-14 w-14' : 'h-14 w-28')}>
          {value ? <img src={value} alt="" className="max-h-full max-w-full object-contain" /> : <ImagePlus className="h-5 w-5 text-muted" aria-hidden />}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => input.current?.click()}>
            {value ? 'Replace' : 'Upload'}
          </Button>
          {value && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange('')}>
              <Trash2 className="h-4 w-4" aria-hidden /> Remove
            </Button>
          )}
        </div>
        <input ref={input} type="file" accept={ACCEPT} className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
      </div>
    </Field>
  );
};

/** Collapsible editor section. */
export const EditorSection = ({ title, description, children }: { title: string; description?: string; children: ReactNode }) => (
  <section className="space-y-4 border-b border-line px-5 py-5 last:border-b-0">
    <div>
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {description && <p className="mt-0.5 text-xs text-muted">{description}</p>}
    </div>
    {children}
  </section>
);

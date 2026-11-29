import { memo } from 'react';
import { ArrowDownToLine, FileText } from 'lucide-react';
import { fileNameFromUrl, truncateMiddle } from '../../helpers.js';

/** Downloadable file row inside a bot message. */
export const FileBlock = memo(({ url, name }: { url: string; name?: string }) => {
  const label = name || fileNameFromUrl(url);
  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <FileText size={17} />
      </div>
      <p className="min-w-0 flex-1 truncate text-sm font-medium text-ink" title={label}>{truncateMiddle(label, 30)}</p>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        download
        aria-label={`Download ${label}`}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-muted hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <ArrowDownToLine size={14} />
      </a>
    </div>
  );
});
FileBlock.displayName = 'FileBlock';

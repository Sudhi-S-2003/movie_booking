import React, { memo } from 'react';
import {
  FileText, Archive, Image as ImageIcon, File as FileIcon, ArrowDownToLine,
  FileSpreadsheet, FileAudio, FileVideo, FileCode, Presentation,
} from 'lucide-react';
import { fileNameFromUrl, formatBytes, truncateMiddle } from './helpers.js';
import { CardShell, CardCaption } from './Card.js';
import type { ChatMessage } from '../../types.js';

interface FileBubbleProps {
  msg: ChatMessage;
  isOwn: boolean;
}

type IconT = React.ComponentType<{ size?: number; className?: string }>;
const KINDS: Array<{ exts: string[]; icon: IconT; tone: string }> = [
  { exts: ['pdf'], icon: FileText, tone: 'bg-red-500/15 text-red-500' },
  { exts: ['doc', 'docx', 'txt', 'rtf', 'odt', 'md'], icon: FileText, tone: 'bg-sky-500/15 text-sky-500' },
  { exts: ['xls', 'xlsx', 'csv', 'ods'], icon: FileSpreadsheet, tone: 'bg-emerald-500/15 text-emerald-500' },
  { exts: ['ppt', 'pptx', 'key', 'odp'], icon: Presentation, tone: 'bg-orange-500/15 text-orange-500' },
  { exts: ['zip', 'rar', '7z', 'tar', 'gz'], icon: Archive, tone: 'bg-amber-500/15 text-amber-500' },
  { exts: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'avif'], icon: ImageIcon, tone: 'bg-violet-500/15 text-violet-500' },
  { exts: ['mp3', 'wav', 'ogg', 'm4a', 'flac'], icon: FileAudio, tone: 'bg-pink-500/15 text-pink-500' },
  { exts: ['mp4', 'mov', 'webm', 'mkv', 'avi'], icon: FileVideo, tone: 'bg-indigo-500/15 text-indigo-500' },
  { exts: ['js', 'ts', 'tsx', 'json', 'html', 'css', 'py', 'java', 'xml'], icon: FileCode, tone: 'bg-teal-500/15 text-teal-500' },
];
const kindFor = (name: string) => {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  return { ext, ...(KINDS.find((k) => k.exts.includes(ext)) ?? { icon: FileIcon, tone: 'bg-ink/10 text-muted' }) };
};

/**
 * One attachment row: type icon, middle-truncated name (extension kept),
 * type/size line and a download button. The message model carries no size
 * or progress yet — `bytes` is wired for when it does.
 */
const FileRow: React.FC<{ url: string; bytes?: number }> = ({ url, bytes }) => {
  const name = fileNameFromUrl(url);
  const { ext, icon: Icon, tone } = kindFor(name);
  return (
    <div className="flex items-center gap-3 px-3 py-2.5">
      <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tone}`}>
        <Icon size={19} />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium" title={name}>{truncateMiddle(name, 30)}</p>
        <p className="text-xs uppercase tabular-nums text-muted">
          {ext || 'file'}{bytes !== undefined ? ` · ${formatBytes(bytes)}` : ''}
        </p>
      </div>
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        download
        aria-label={`Download ${name}`}
        title="Download"
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-muted transition-colors hover:text-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <ArrowDownToLine size={15} />
      </a>
    </div>
  );
};

export const FileBubble = memo(({ msg, isOwn }: FileBubbleProps) => {
  const urls = msg.attachments ?? [];
  return (
    <CardShell isOwn={isOwn}>
      {urls.length === 0 ? (
        <p className="px-3 py-2.5 text-sm">{msg.text || 'File'}</p>
      ) : (
        <>
          <div className="divide-y divide-line">
            {urls.map((url, i) => <FileRow key={i} url={url} />)}
          </div>
          <CardCaption text={msg.text} />
        </>
      )}
    </CardShell>
  );
});

FileBubble.displayName = 'FileBubble';

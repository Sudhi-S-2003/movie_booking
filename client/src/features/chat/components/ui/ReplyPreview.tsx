import React, { memo } from 'react';
import { Reply } from 'lucide-react';

interface ReplyPreviewProps {
  senderName: string;
  text: string;
  isOwn?: boolean;
  compact?: boolean;
  onClick?: () => void;
}

export const ReplyPreview = memo(({ senderName, text, isOwn, compact, onClick }: ReplyPreviewProps) => {
  const isClickable = !!onClick;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (onClick && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      onClick();
    }
  };

  return (
    <div
      onClick={(e) => {
        if (onClick) {
          e.stopPropagation();
          onClick();
        }
      }}
      onKeyDown={handleKeyDown}
      role={isClickable ? 'button' : undefined}
      tabIndex={isClickable ? 0 : undefined}
      className={`mb-1.5 pl-2.5 border-l-[3px] flex items-start gap-1.5 ${
        isOwn ? 'border-white/60 bg-black/15 rounded-r-md pr-2' : 'border-accent-blue/50 bg-ink/5 rounded-r-md pr-2'
      } ${compact ? 'py-0.5' : 'py-1'} ${isClickable ? 'cursor-pointer hover:bg-black/10 rounded-r transition-colors' : ''}`}
    >
      {isClickable && <Reply size={10} className={`mt-0.5 flex-shrink-0 ${isOwn ? 'opacity-70' : 'text-accent-blue/40'}`} />}
      <div className="min-w-0 flex-1">
        <p className={`text-xs font-bold ${isOwn ? 'opacity-90' : 'text-accent-blue/70'}`}>{senderName}</p>
        <p className={`text-xs ${isOwn ? 'opacity-75' : 'text-muted'} line-clamp-1`}>{text}</p>
      </div>
    </div>
  );
});

ReplyPreview.displayName = 'ReplyPreview';

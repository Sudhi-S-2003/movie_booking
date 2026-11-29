import { memo, useState } from 'react';
import { ImageLightbox } from './ImageLightbox.js';
import type { ChatMessage } from '../../types.js';

interface ImageBubbleProps {
  msg: ChatMessage;
  isOwn: boolean;
}

/**
 * Image message. Single image: natural aspect ratio, capped at 320px wide and
 * 360px tall. Two images: side by side. Three or more: 2x2 grid, the fourth
 * tile shows "+N" when there are more. Any tile opens the lightbox. Caption
 * renders below the media inside the same bubble.
 */
export const ImageBubble = memo(({ msg, isOwn }: ImageBubbleProps) => {
  const urls = msg.attachments ?? [];
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  const frame = isOwn ? 'bg-primary text-white' : 'bg-surface-2 border border-line text-ink';

  if (urls.length === 0) {
    return <div className={`rounded-2xl px-3 py-2 text-sm break-words ${frame}`}>{msg.text || 'Photo'}</div>;
  }

  const shown = urls.slice(0, 4);
  const extra = urls.length - shown.length;
  const count = shown.length;
  const grid = count === 1 ? 'grid-cols-1' : 'grid-cols-2';

  return (
    <>
      <div className={`w-fit max-w-[min(320px,100%)] overflow-hidden rounded-2xl p-0.5 ${frame}`}>
        <div className={`grid gap-0.5 overflow-hidden rounded-[14px] ${grid}`}>
          {shown.map((url, i) => {
            const isLastWithOverflow = i === count - 1 && extra > 0;
            const spanFull = count === 3 && i === 0; // 3 images: one wide on top, two below
            return (
              <button
                key={i}
                type="button"
                onClick={() => setLightboxIdx(i)}
                className={`group/img relative block overflow-hidden bg-ink/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  spanFull ? 'col-span-2' : ''
                }`}
                aria-label={`Open image ${i + 1} of ${urls.length}`}
              >
                <img
                  src={url}
                  alt={`Attachment ${i + 1}`}
                  loading="lazy"
                  className={`block transition-transform duration-300 group-hover/img:scale-[1.02] ${
                    count === 1
                      ? 'h-auto max-h-[360px] w-auto max-w-full object-contain'
                      : spanFull
                        ? 'aspect-[2/1] w-full object-cover'
                        : 'aspect-square w-full object-cover'
                  }`}
                  style={count === 1 ? { minWidth: 120, minHeight: 80 } : { width: 158 }}
                />
                {isLastWithOverflow && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/55 text-xl font-bold tabular-nums text-white">
                    +{extra}
                  </div>
                )}
              </button>
            );
          })}
        </div>
        {msg.text?.trim() && (
          <p className="px-2.5 pb-1.5 pt-1.5 text-sm leading-relaxed break-words [overflow-wrap:anywhere]">{msg.text}</p>
        )}
      </div>

      {lightboxIdx !== null && (
        <ImageLightbox urls={urls} index={lightboxIdx} onClose={() => setLightboxIdx(null)} onIndex={(next) => setLightboxIdx(next)} />
      )}
    </>
  );
});

ImageBubble.displayName = 'ImageBubble';

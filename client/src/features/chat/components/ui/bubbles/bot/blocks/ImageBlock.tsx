import { memo, useState } from 'react';
import { ImageLightbox } from '../../ImageLightbox.js';

/** Image block: natural aspect, max 360px tall; tap opens the shared lightbox. */
export const ImageBlock = memo(({ url, alt }: { url: string; alt?: string }) => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="block w-full bg-ink/5 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary" aria-label={alt ? `Open image: ${alt}` : 'Open image'}>
        <img src={url} alt={alt ?? ''} loading="lazy" className="mx-auto block max-h-[360px] w-full object-cover" />
      </button>
      {open && <ImageLightbox urls={[url]} index={0} onClose={() => setOpen(false)} onIndex={() => undefined} />}
    </>
  );
});
ImageBlock.displayName = 'ImageBlock';

import { memo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { http } from '../../../../../services/api/http.js';

interface UrlMeta {
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
}

const URL_RE = /https?:\/\/[^\s<>"')]+/i;

/** First http(s) URL in a message, or null. */
export const firstUrl = (text: string | undefined): string | null => {
  const m = text?.match(URL_RE);
  return m ? m[0].replace(/[.,;:!?]+$/, '') : null;
};

const domainOf = (url: string): string => {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
};

/**
 * Link preview card under a text message. One request per distinct URL,
 * cached forever by react-query (previews are metered server-side), no
 * retries; on failure or empty metadata nothing renders — the inline link
 * chip in the text is the fallback.
 */
export const LinkPreview = memo(({ url, isOwn }: { url: string; isOwn: boolean }) => {
  const { data } = useQuery({
    queryKey: ['url-preview', url],
    queryFn: async () => (await http.get<{ data: UrlMeta }>('/url/preview', { params: { url } })).data,
    staleTime: Infinity,
    gcTime: 60 * 60 * 1000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  if (!data || (!data.title && !data.description && !data.image)) return null;

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`mt-1.5 block overflow-hidden rounded-xl border no-underline transition-colors ${
        isOwn ? 'border-white/20 bg-black/15 hover:bg-black/25 text-white' : 'border-line bg-surface hover:bg-background text-ink'
      }`}
    >
      {data.image && (
        <img src={data.image} alt="" loading="lazy" className="block max-h-40 w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
      )}
      <div className="space-y-0.5 px-2.5 py-2">
        <p className={`truncate text-[11px] uppercase tracking-wide ${isOwn ? 'text-white/70' : 'text-muted'}`}>{data.siteName || domainOf(url)}</p>
        {data.title && <p className="line-clamp-2 text-sm font-semibold leading-snug">{data.title}</p>}
        {data.description && <p className={`line-clamp-2 text-xs ${isOwn ? 'text-white/80' : 'text-muted'}`}>{data.description}</p>}
      </div>
    </a>
  );
});

LinkPreview.displayName = 'LinkPreview';

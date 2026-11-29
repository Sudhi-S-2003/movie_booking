import { useEffect, useState, useCallback } from 'react';
import type React from 'react';
import { loadEmojiData, searchEmoji, getSkinTone, nativeFor, recordEmojiUse, type EmojiEntry } from './emojiData.js';

/**
 * Composer ":sho" → emoji suggestions (top 6). Keeps its own small state;
 * `onKey` consumes ArrowUp/Down, Tab/Enter and Escape while the list is open.
 */
export const useShortcodeSuggestions = (onPick: (native: string) => void, userId?: string) => {
  const [query, setQuery] = useState<string | null>(null);
  const [results, setResults] = useState<EmojiEntry[]>([]);
  const [active, setActive] = useState(0);

  useEffect(() => {
    if (!query) { setResults([]); return; }
    let alive = true;
    loadEmojiData()
      .then((d) => { if (alive) { setResults(searchEmoji(d, query, 6)); setActive(0); } })
      .catch(() => alive && setResults([]));
    return () => { alive = false; };
  }, [query]);

  const choose = useCallback((e: EmojiEntry | undefined) => {
    if (!e) return;
    recordEmojiUse(e.id, userId);
    onPick(nativeFor(e, getSkinTone()));
    setQuery(null);
  }, [onPick, userId]);

  const onKey = useCallback((e: React.KeyboardEvent): boolean => {
    if (!query || results.length === 0) return false;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % results.length); return true; }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + results.length) % results.length); return true; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(results[active]); return true; }
    if (e.key === 'Escape') { e.preventDefault(); setQuery(null); return true; }
    return false;
  }, [query, results, active, choose]);

  return { query, setQuery, results: query ? results : [], active, setActive, choose, onKey };
};

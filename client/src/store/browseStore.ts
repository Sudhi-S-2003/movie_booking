import { create } from 'zustand';
import { moviesApi } from '../services/api/index.js';
import { theatresApi } from '../services/api/index.js';

export interface Pagination {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// ── Movies ────────────────────────────────────────────────────────────────────

export interface MoviesFilters {
  /** '' = every status. */
  status: string;
  genre: string;
  language: string;
  search: string;
}

export const MOVIES_DEFAULTS: MoviesFilters = { status: 'now-showing', genre: '', language: '', search: '' };
const MOVIES_LIMIT = 20;

interface MoviesState {
  movies: any[];
  filters: MoviesFilters;
  page: number;
  pagination: Pagination | null;
  loading: boolean;

  setFilters: (f: Partial<MoviesFilters>) => void;
  setPage: (p: number) => void;
  resetFilters: () => void;
  fetch: () => Promise<void>;
}

export const useMoviesStore = create<MoviesState>((set, get) => ({
  movies: [],
  filters: MOVIES_DEFAULTS,
  page: 1,
  pagination: null,
  loading: false,

  setFilters: (f) => set((s) => ({ filters: { ...s.filters, ...f }, page: 1 })),
  setPage: (p) => set({ page: p }),
  resetFilters: () => set({ filters: MOVIES_DEFAULTS, page: 1 }),

  fetch: async () => {
    // Only the newest request may update the list: switching filters quickly
    // could otherwise let a slower, older response overwrite the current one.
    const id = ++moviesRequest;
    set({ loading: true });
    const { filters, page } = get();
    try {
      const res = await moviesApi.list({
        ...(filters.status ? { status: filters.status } : {}),
        ...(filters.genre ? { genre: filters.genre } : {}),
        ...(filters.language ? { language: filters.language } : {}),
        ...(filters.search.trim() ? { q: filters.search.trim() } : {}),
        page,
        limit: MOVIES_LIMIT,
      });
      if (id !== moviesRequest) return;
      set({ movies: res.movies, pagination: res.pagination as Pagination });
    } catch (err) {
      if (id === moviesRequest) console.error('Failed to fetch movies:', err);
    } finally {
      if (id === moviesRequest) set({ loading: false });
    }
  },
}));
let moviesRequest = 0;

// ── Theatres ──────────────────────────────────────────────────────────────────

export interface TheatresFilters {
  search: string;
}

const THEATRES_DEFAULTS: TheatresFilters = { search: '' };
const THEATRES_LIMIT = 12;

interface TheatresState {
  theatres: any[];
  filters: TheatresFilters;
  page: number;
  pagination: Pagination | null;
  loading: boolean;

  setFilters: (f: Partial<TheatresFilters>) => void;
  setPage: (p: number) => void;
  resetFilters: () => void;
  fetch: (city: string | null) => Promise<void>;
}

export const useTheatresStore = create<TheatresState>((set, get) => ({
  theatres: [],
  filters: THEATRES_DEFAULTS,
  page: 1,
  pagination: null,
  loading: false,

  setFilters: (f) => set((s) => ({ filters: { ...s.filters, ...f }, page: 1 })),
  setPage: (p) => set({ page: p }),
  resetFilters: () => set({ filters: THEATRES_DEFAULTS, page: 1 }),

  fetch: async (city) => {
    const id = ++theatresRequest; // newest request wins (see movies)
    set({ loading: true });
    const { filters, page } = get();
    try {
      const res = await theatresApi.list({
        city: city ?? undefined,
        q: filters.search.trim() || undefined,
        page,
        limit: THEATRES_LIMIT,
      });
      if (id !== theatresRequest) return;
      set({ theatres: res.theatres, pagination: res.pagination as Pagination });
    } catch (err) {
      if (id === theatresRequest) console.error('Failed to fetch theatres:', err);
    } finally {
      if (id === theatresRequest) set({ loading: false });
    }
  },
}));
let theatresRequest = 0;

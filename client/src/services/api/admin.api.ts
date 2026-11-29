import { http } from './http.js';
import type {
  ScreenResponse,
  ScreensListResponse,
  ShowtimeResponse,
  TheatreResponse,
  TheatresListResponse,
  ShowtimesListResponse,
} from '../../types/api.js';
import type { LayoutRow, Screen, Showtime, Theatre } from '../../types/models.js';

export type CounterPaymentMethod = 'cash' | 'card' | 'upi' | 'other';

/** One box-office receipt (one or more seats sold together). */
export interface CounterSale {
  transactionId: string;
  seatIds: string[];
  total: number;
  createdAt: string;
  counter?: { customerName?: string; customerPhone?: string; paymentMethod?: CounterPaymentMethod; note?: string };
}

export interface AdminTheatresQuery {
  q?: string;
  page?: number;
  limit?: number;
}

export interface SubscriptionRequest {
  _id: string;
  userId: { _id: string; name: string; email: string };
  monthlyLimit: number;
  durationMonths: number;
  priceDisplay: number;
  status: 'pending' | 'approved' | 'rejected';
  userNote?: string;
  adminNote?: string;
  discountPct?: number;
  createdAt: string;
  updatedAt: string;
}

export interface SubscriptionRequestsResponse {
  requests: SubscriptionRequest[];
  pagination: {
    total: number;
    page: number;
    limit: number;
    pages: number;
  };
}

export const adminApi = {
  listTheatres: (params?: AdminTheatresQuery) =>
    http.get<TheatresListResponse>('/movie-ops/theatres', {
      params: (params ?? {}) as Record<string, unknown>,
    }),

  createTheatre: (data: Partial<Theatre>) =>
    http.post<TheatreResponse>('/movie-ops/theatres', data),

  listScreens: (theatreId: string, params?: { page?: number; limit?: number }) =>
    http.get<ScreensListResponse>(`/movie-ops/theatres/${theatreId}/screens`, {
      params: (params ?? {}) as Record<string, unknown>,
    }),

  updateScreenLayout: (screenId: string, layout: LayoutRow[], totalCapacity: number) =>
    http.put<ScreenResponse>(`/movie-ops/screens/${screenId}/layout`, {
      layout,
      totalCapacity,
    }),

  createScreen: (data: Partial<Screen>) =>
    http.post<ScreenResponse>('/movie-ops/screens', data),

  createShowtime: (data: Partial<Showtime>) =>
    http.post<ShowtimeResponse>('/movie-ops/showtimes', data),

  listShowtimesByScreen: (screenId: string, params?: { page?: number; limit?: number }) =>
    http.get<ShowtimesListResponse>(`/movie-ops/screens/${screenId}/showtimes`, {
      params: (params ?? {}) as Record<string, unknown>,
    }),

  updateShowtime: (id: string, data: Partial<Showtime>) =>
    http.put<ShowtimeResponse>(`/movie-ops/showtimes/${id}`, data),

  deleteShowtime: (id: string) =>
    http.delete<{ message: string }>(`/movie-ops/showtimes/${id}`),

  // ── Box office (counter sales: no platform fee, owner-only) ──
  listCounterSales: (showtimeId: string) =>
    http.get<{ data: { sales: CounterSale[]; summary: { tickets: number; revenue: number; sales: number } } }>(`/movie-ops/showtimes/${showtimeId}/counter-sales`),

  createCounterSale: (showtimeId: string, body: { seatIds: string[]; paymentMethod: CounterPaymentMethod; customerName?: string; customerPhone?: string; note?: string }) =>
    http.post<{ data: { transactionId: string; seatIds: string[]; total: number; paymentMethod: CounterPaymentMethod } }>(`/movie-ops/showtimes/${showtimeId}/counter-sales`, body),

  voidCounterSale: (transactionId: string) =>
    http.delete<{ data: { voided: number } }>(`/movie-ops/counter-sales/${encodeURIComponent(transactionId)}`),

  getSubscriptionRequests: (params?: { page?: number; limit?: number; status?: string }) =>
    http.get<SubscriptionRequestsResponse>('/movie-ops/subscription-requests', {
      params: (params ?? {}) as Record<string, unknown>,
    }),

  updateSubscriptionRequest: (id: string, status: 'approved' | 'rejected', adminNote?: string, discountPct?: number) =>
    http.patch<{ request: SubscriptionRequest }>(`/movie-ops/subscription-requests/${id}`, { status, adminNote, discountPct }),
};

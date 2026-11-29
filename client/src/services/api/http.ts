// ─────────────────────────────────────────────────────────────────────────────
// Typed HTTP client
//
// Thin wrapper around axios that:
//   1. Attaches the auth bearer token on every request
//   2. Centralizes 401 handling (logout + redirect)
//   3. Unwraps the server's `{ success, ...payload }` envelope so callers
//      receive just the payload — e.g. `const { movies } = await http.get(...)`
//   4. Converts failure envelopes into thrown `ApiError`s with typed fields
//
// Every domain service (movies.api.ts, bookings.api.ts, ...) should import
// `http` from here and NEVER touch axios directly.
// ─────────────────────────────────────────────────────────────────────────────

import axios, {
  AxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type AxiosResponse,
} from 'axios';
import { useAuthStore } from '../../store/authStore.js';
import { env } from '../../config/env.js';
import { currentPortal, portalPath, portalHeaderValue, handleResolvedPortal, goToPortal } from '../../features/tenancy/tenant.js';

export const API_URL = env.VITE_API_URL;


/** Structured error thrown whenever a request fails (network or server-side). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors?: Record<string, string>;

  constructor(message: string, status: number, code = 'UNKNOWN', fieldErrors?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (fieldErrors) this.fieldErrors = fieldErrors;
  }
}

/** Options we pass through to axios on every call. */
export interface RequestOptions {
  params?: Record<string, unknown>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  onDownloadProgress?: (progressEvent: any) => void;
}

const axiosClient: AxiosInstance = axios.create({
  baseURL: API_URL,
});

axiosClient.interceptors.request.use((config) => {
  const token = useAuthStore.getState().token;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  // Every request is scoped to the reseller portal in the URL (/<code>/...).
  config.headers['X-Reseller'] = portalHeaderValue();
  return config;
});

/**
 * WRONG_PORTAL: the account belongs to another reseller's portal. Send the
 * user there to sign in (signing out locally if the session was active).
 */
const redirectToHomePortal = (error: AxiosError<{ code?: string; details?: { resellerCode?: string } }>) => {
  const body = error.response?.data;
  if (error.response?.status !== 403 || body?.code !== 'WRONG_PORTAL') return false;
  const home = body.details?.resellerCode;
  const isLoginCall = String(error.config?.url ?? '').includes('/auth/login');
  if (!isLoginCall) useAuthStore.getState().logout();
  goToPortal(home, '/login');
  return true;
};

/**
 * We skip the auto-redirect to /login when the user is on a signed-URL
 * chat page (`/chat/:id?signature=...`). Those pages authenticate via the
 * URL signature, not via JWT — a stray 401 on an unrelated background
 * call (e.g. the auth store containing a stale token from a previous
 * session) must not navigate the iframe off the chat widget.
 */
const isSignedChatContext = (): boolean => {
  if (typeof window === 'undefined') return false;
  const { pathname, search } = window.location;
  if (!pathname.startsWith('/chat/')) return false;
  return new URLSearchParams(search).has('signature');
};

let refreshInFlight: Promise<string> | null = null;

/**
 * Exchange the refresh token for a new access token (single-flight: concurrent
 * callers — HTTP retries and the socket manager — share one request). Rejects
 * when there is no refresh token or the server refuses it; the caller decides
 * whether that means logout.
 */
export const refreshAccessToken = (): Promise<string> => {
  if (refreshInFlight) return refreshInFlight;
  const refreshToken = useAuthStore.getState().refreshToken;
  if (!refreshToken) return Promise.reject(new Error('No refresh token'));
  refreshInFlight = axios
    .post<{ success: boolean; token: string; refreshToken: string; user: any }>(`${API_URL}/auth/refresh`, { refreshToken })
    .then(({ data }) => {
      useAuthStore.getState().setAuth(data.user, data.token, data.refreshToken);
      return data.token;
    })
    .finally(() => { refreshInFlight = null; });
  return refreshInFlight;
};

let isRefreshing = false;
let failedQueue: Array<{ resolve: (token: string) => void; reject: (err: any) => void }> = [];

const processQueue = (error: any, token: string | null = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token!);
    }
  });
  failedQueue = [];
};

axiosClient.interceptors.response.use(
  (response) => {
    // Unknown/inactive reseller in the URL → continue on the default portal.
    handleResolvedPortal(response.headers['x-reseller-resolved'] as string | undefined);
    return response;
  },
  async (error: AxiosError<{ message?: string; errors?: Record<string, string> }>) => {
    const originalRequest = error.config as any;
    handleResolvedPortal(error.response?.headers?.['x-reseller-resolved'] as string | undefined);
    if (redirectToHomePortal(error as AxiosError<{ code?: string; details?: { resellerCode?: string } }>)) {
      return Promise.reject(error);
    }

    if (error.response?.status === 401 && !originalRequest._retry) {
      if (isSignedChatContext()) {
        // Guest flow — don't touch the auth store, don't redirect the iframe.
        return Promise.reject(error);
      }

      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({
            resolve: (token: string) => {
              originalRequest.headers.Authorization = `Bearer ${token}`;
              resolve(axiosClient(originalRequest));
            },
            reject: (err: any) => {
              reject(err);
            },
          });
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      const refreshToken = useAuthStore.getState().refreshToken;

      if (!refreshToken) {
        useAuthStore.getState().logout();
        if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
          window.location.href = portalPath(currentPortal.code, '/login');
        }
        return Promise.reject(error);
      }

      try {
        const newAccessToken = await refreshAccessToken();

        processQueue(null, newAccessToken);
        
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return axiosClient(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        useAuthStore.getState().logout();
        if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
          window.location.href = portalPath(currentPortal.code, '/login');
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  },
);

/**
 * Drop `undefined` values from an options object before handing it to axios.
 * Needed for `exactOptionalPropertyTypes` compatibility in service call sites.
 */
const cleanConfig = (opts?: RequestOptions): AxiosRequestConfig => {
  if (!opts) return {};
  const config: AxiosRequestConfig = {};
  if (opts.params !== undefined) config.params = opts.params;
  if (opts.headers !== undefined) config.headers = opts.headers;
  if (opts.signal !== undefined) config.signal = opts.signal;
  if (opts.onDownloadProgress !== undefined) config.onDownloadProgress = opts.onDownloadProgress;
  return config;
};

/**
 * Unwrap a server response envelope, throwing an ApiError on non-success.
 *
 * The server convention is `res.json({ success: true, ...payload })`, so the
 * full response body is shaped like `{ success: boolean, <keys> }`. We strip
 * `success` and return the rest as the typed payload.
 */
const unwrap = <T>(response: AxiosResponse<Record<string, unknown>>): T => {
  const body = response.data;
  if (body && body['success'] === false) {
    throw new ApiError(
      (body['message'] as string) ?? 'Request failed',
      response.status,
      'API_ERROR',
      body['errors'] as Record<string, string> | undefined,
    );
  }
  // Strip the envelope flag so callers get just the payload keys.
  if (body && typeof body === 'object' && 'success' in body) {
    const { success: _ignored, ...payload } = body;
    return payload as T;
  }
  return body as T;
};

/** Normalize axios errors into ApiError so callers can `catch (e: ApiError)`. */
const toApiError = (err: unknown): ApiError => {
  if (err instanceof ApiError) return err;
  if (axios.isAxiosError(err)) {
    const status = err.response?.status ?? 0;
    const body = err.response?.data as
      | { message?: string; code?: string; errors?: Record<string, string>; details?: { fieldErrors?: Record<string, string> } }
      | undefined;
    // Server envelope: { success:false, code, message, details:{ fieldErrors } }.
    return new ApiError(
      body?.message ?? err.message ?? "Network error",
      status,
      body?.code ?? err.code ?? "NETWORK_ERROR",
      body?.errors ?? body?.details?.fieldErrors,
    );
  }
  if (err instanceof Error) return new ApiError(err.message, 0, 'UNKNOWN');
  return new ApiError('Unknown error', 0, 'UNKNOWN');
};

const run = async <T>(fn: () => Promise<AxiosResponse<Record<string, unknown>>>): Promise<T> => {
  try {
    const res = await fn();
    return unwrap<T>(res);
  } catch (err) {
    throw toApiError(err);
  }
};

/** The singleton typed HTTP client. All domain services call through this. */
export const http = {
  get:    <T>(url: string, opts?: RequestOptions) =>
    run<T>(() => axiosClient.get(url, cleanConfig(opts))),

  post:   <T>(url: string, body?: unknown, opts?: RequestOptions) =>
    run<T>(() => axiosClient.post(url, body, cleanConfig(opts))),

  put:    <T>(url: string, body?: unknown, opts?: RequestOptions) =>
    run<T>(() => axiosClient.put(url, body, cleanConfig(opts))),

  patch:  <T>(url: string, body?: unknown, opts?: RequestOptions) =>
    run<T>(() => axiosClient.patch(url, body, cleanConfig(opts))),

  delete: <T>(url: string, opts?: RequestOptions) =>
    run<T>(() => axiosClient.delete(url, cleanConfig(opts))),
};

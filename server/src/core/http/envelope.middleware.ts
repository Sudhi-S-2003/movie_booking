import type { NextFunction, Request, Response } from 'express';
import { ERROR_CODES } from './error.constants.js';

/**
 * Response-envelope guarantee: every error body (`success: false`) carries a
 * machine-readable `code`.
 *
 * New code throws `Errors.*` / `ApiError` and lets the central error
 * middleware build the body (which always has `code`). Older handlers still
 * answer inline with `res.status(4xx).json({ success: false, message })` or,
 * for message validation, `{ success: false, reason }`. Rather than touching
 * every call site, this middleware fills in a status-derived `code` when one
 * is missing — existing fields (`message`, `reason`, extras) are untouched,
 * so current clients keep working.
 */
export const STATUS_CODES: Record<number, string> = {
  400: ERROR_CODES.BAD_REQUEST,
  401: ERROR_CODES.UNAUTHORIZED,
  402: 'PAYMENT_REQUIRED',
  403: ERROR_CODES.FORBIDDEN,
  404: ERROR_CODES.NOT_FOUND,
  409: ERROR_CODES.CONFLICT,
  410: 'GONE',
  413: 'PAYLOAD_TOO_LARGE',
  422: 'UNPROCESSABLE',
  429: 'RATE_LIMITED',
  500: ERROR_CODES.INTERNAL_ERROR,
  503: 'SERVICE_UNAVAILABLE',
};

export const codeForStatus = (status: number): string =>
  STATUS_CODES[status] ?? (status >= 500 ? ERROR_CODES.INTERNAL_ERROR : ERROR_CODES.BAD_REQUEST);

/** Pure helper (unit-tested): add `code` to an error body that lacks one. */
export const withErrorCode = (status: number, body: unknown): unknown => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return body;
  const b = body as Record<string, unknown>;
  if (b.success !== false || (typeof b.code === 'string' && b.code)) return body;
  // Message-content validation answers `{ reason }`: keep it, add a stable code.
  const code = typeof b.reason === 'string' && status === 400 ? ERROR_CODES.VALIDATION_ERROR : codeForStatus(status);
  return { ...b, code };
};

export const ensureErrorCode = (_req: Request, res: Response, next: NextFunction) => {
  const json = res.json.bind(res);
  res.json = ((body?: unknown) => json(withErrorCode(res.statusCode, body))) as Response['json'];
  next();
};

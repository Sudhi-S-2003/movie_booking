import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import ApiError from './ApiError.js';
import { HTTP_STATUS, ERROR_CODES } from './error.constants.js';
import { ProtectedRecordError } from '../../db/systemContext.js';
import { env } from '../../env.js';

export interface ErrorResponse {
  status: number;
  body: { success: false; code: string; message: string; details?: unknown; stack?: string };
  /** True when the error was unexpected and should be logged server-side. */
  unexpected: boolean;
}

/** Plain `Error`s thrown by our own services with a user-facing message. */
const USER_FACING = [
  { re: /not found/i, status: HTTP_STATUS.NOT_FOUND, code: ERROR_CODES.NOT_FOUND },
  { re: /\b(invalid|required|must|cannot|can't|not allowed|already|exceeds|too (long|large|many)|unsupported|expired)\b/i, status: HTTP_STATUS.BAD_REQUEST, code: ERROR_CODES.BAD_REQUEST },
];

/**
 * Map any thrown value to an HTTP response. Known error types get precise
 * status codes; anything unexpected becomes a generic 500 so internal
 * details (stack traces, driver messages) never reach clients.
 */
export const toErrorResponse = (err: unknown): ErrorResponse => {
  if (err instanceof ApiError) {
    return {
      status: err.statusCode,
      unexpected: err.statusCode >= 500,
      body: {
        success: false, code: err.code, message: err.message, details: err.details,
        ...(env.NODE_ENV === 'development' && err.stack ? { stack: err.stack } : {}),
      },
    };
  }
  if (err instanceof ProtectedRecordError) {
    return { status: 403, unexpected: false, body: { success: false, code: err.code, message: err.message } };
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const fieldErrors = Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, v.message]));
    return { status: HTTP_STATUS.BAD_REQUEST, unexpected: false, body: { success: false, code: ERROR_CODES.VALIDATION_ERROR, message: 'Validation failed', details: { fieldErrors } } };
  }
  if (err instanceof mongoose.Error.CastError) {
    return { status: HTTP_STATUS.BAD_REQUEST, unexpected: false, body: { success: false, code: ERROR_CODES.BAD_REQUEST, message: `Invalid ${err.path}` } };
  }
  if (typeof err === 'object' && err !== null && (err as { code?: number }).code === 11000) {
    const keys = Object.keys((err as { keyValue?: object }).keyValue ?? {});
    return { status: HTTP_STATUS.CONFLICT, unexpected: false, body: { success: false, code: ERROR_CODES.CONFLICT, message: `${keys.join(', ') || 'Value'} already exists` } };
  }
  if (typeof err === 'object' && err !== null && (err as { type?: string }).type === 'entity.parse.failed') {
    return { status: HTTP_STATUS.BAD_REQUEST, unexpected: false, body: { success: false, code: ERROR_CODES.BAD_REQUEST, message: 'Malformed JSON body' } };
  }
  // Our own plain errors with a clearly user-facing message (never driver errors).
  if (err instanceof Error && !/^Mongo|^Mongoose|TypeError|ReferenceError|SyntaxError/.test(err.name) && err.message.length <= 200) {
    const match = USER_FACING.find((m) => m.re.test(err.message));
    if (match) return { status: match.status, unexpected: false, body: { success: false, code: match.code, message: err.message } };
  }
  return { status: HTTP_STATUS.INTERNAL, unexpected: true, body: { success: false, code: ERROR_CODES.INTERNAL_ERROR, message: 'Internal Server Error' } };
};

/**
 * Send an error from inside a handler's own try/catch (older controllers).
 * Prefer throwing and letting `errorMiddleware` respond in new code.
 */
export const sendError = (res: Response, err: unknown, req?: Pick<Request, 'method' | 'originalUrl'>) => {
  if (res.headersSent) return;
  const { status, body, unexpected } = toErrorResponse(err);
  if (unexpected) console.error(`[error]${req ? ` ${req.method} ${req.originalUrl}` : ''}:`, err);
  res.status(status).json(body);
};

/** Central Express error handler (registered last in app.ts). */
const errorMiddleware = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
  sendError(res, err, req);
};

export default errorMiddleware;

import { ApiError } from '../../../../services/api/http.js';

/**
 * Why a message could not be sent, in words the sender can act on. Shown as a
 * toast next to the "failed — tap to retry" bubble, which alone says nothing.
 * Guests never see the owner's billing state (it isn't theirs to fix).
 */
export const sendFailureMessage = (err: unknown, isGuest: boolean): string => {
  if (!(err instanceof ApiError)) {
    return typeof navigator !== 'undefined' && navigator.onLine === false
      ? 'You are offline. The message will not send until you reconnect — tap it to retry.'
      : 'The message could not be sent. Tap it to retry.';
  }
  switch (err.status) {
    case 429: // guest rate limit / owner's daily guest budget: the server explains
      return err.message || 'Too many messages. Please wait a moment.';
    case 402:
      return isGuest
        ? 'This chat is temporarily unavailable. Please try again later.'
        : 'Not enough balance to send. Top up your wallet and tap the message to retry.';
    case 403: // frozen / overdue invoice / only admins can post
      return isGuest ? 'This chat is not accepting messages right now.' : (err.message || 'You cannot send messages here.');
    case 400:
      return err.code === 'VALIDATION_ERROR'
        ? 'This message cannot be sent (it may be too long or empty).'
        : err.message || 'This message cannot be sent.';
    case 401:
      return isGuest ? 'This chat link has expired. Reload the page to continue.' : 'Your session has expired. Please sign in again.';
    default:
      return 'The message could not be sent. Tap it to retry.';
  }
};

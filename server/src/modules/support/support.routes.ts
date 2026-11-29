import { Router } from 'express';
import { publicWriteRateLimiter } from '../../middleware/rateLimit.middleware.js';
import type { RequestHandler } from 'express';
import {
  createIssue,
  getMyIssues,
  getAllIssues,
  addReply,
  updateIssueStatus,
  getIssueMessages,
  markMessagesRead,
  getUnreadCounts,
} from './support.controller.js';
import { isAuthenticated, optionalAuthenticate } from '../../middleware/auth.middleware.js';
import { requirePermission } from '../access/access.middleware.js';
import { Permission } from '../access/access.constants.js';

const router = Router();

// Support routes handle both authenticated users and guests (via optionalAuthenticate + guest session logic in controllers)
router.post('/', publicWriteRateLimiter, optionalAuthenticate as RequestHandler, createIssue as RequestHandler);
router.get('/my', optionalAuthenticate as RequestHandler, getMyIssues as RequestHandler);
// Staff queue: same permission (support.manage) as every other staff check.
router.get('/all', isAuthenticated as RequestHandler, requirePermission(Permission.SUPPORT_MANAGE), getAllIssues as RequestHandler);
router.get('/unread-counts', isAuthenticated as RequestHandler, getUnreadCounts as RequestHandler);
router.get('/:id/messages', optionalAuthenticate as RequestHandler, getIssueMessages as RequestHandler);
router.post('/:id/replies', optionalAuthenticate as RequestHandler, addReply as RequestHandler);
// Owners, staff, and guests holding the ticket token (x-guest-token).
router.post('/:id/messages/read', optionalAuthenticate as RequestHandler, markMessagesRead as RequestHandler);
router.patch('/:id/status', optionalAuthenticate as RequestHandler, updateIssueStatus as RequestHandler);

export default router;

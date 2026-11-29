import { Router } from 'express';
import { isAuthenticated } from '../../middleware/auth.middleware.js';
import * as c from './bot.controller.js';
import { requireService } from '../catalog/catalog.middleware.js';
import { SERVICE_KEYS } from '../catalog/catalog.registry.js';

/** Chatbot v2 builder API: mounted at /api/chatbots behind gate('chatbot'). Chat-side routes are in `chatSideRouter` below. See docs/chatbot/DESIGN.md. */
const router = Router();
router.use(isAuthenticated);

router.get('/templates', c.templates);
router.get('/', c.list);
router.post('/', c.create);
router.get('/:id', c.get);
router.patch('/:id', c.update);
router.delete('/:id', c.remove);
router.post('/:id/duplicate', c.duplicate);

router.put('/:id/draft', c.saveDraft);
router.post('/:id/validate', c.validate);
router.post('/:id/publish', c.publish);
router.get('/:id/versions', c.versions);
router.post('/:id/versions/:version/rollback', c.rollback);
router.post('/:id/pause', c.pause);
router.post('/:id/resume', c.resume);

router.post('/:id/test', c.test);
router.get('/:id/analytics', c.analytics);
router.get('/:id/insights', c.insights);
router.post('/:id/faq/parse', c.faqParse);
router.post('/:id/faq/apply', c.faqApply);
router.post('/:id/preview-link', c.previewLink);
router.post('/:id/ai-draft', c.aiDraft);
router.get('/:id/agents', c.agents);
router.get('/:id/bindings', c.listBindings);
router.post('/:id/bindings', c.bind);
router.delete('/:id/bindings/:conversationId', c.unbind);
router.put('/:id/secrets/:name', c.putSecret);
router.delete('/:id/secrets/:name', c.deleteSecret);

export default router;

/**
 * Chat-side endpoints anyone who can chat uses, without a chatbot (builder)
 * subscription. Mounted at /api/chatbots before the builder router. The chat
 * gate is applied per route, not with router.use: the two routers share the
 * prefix, so a router-level gate would also block builder requests.
 * Each handler checks the caller's role on the conversation.
 */
export const chatSideRouter = Router();
const chatSide = [isAuthenticated, requireService(SERVICE_KEYS.CHAT)];
chatSideRouter.get('/available', ...chatSide, c.available);
chatSideRouter.post('/:id/conversations', ...chatSide, c.startConversation);
// Live agent handoff (docs/chatbot/README.md → "Live handoff")
chatSideRouter.get('/handoffs', ...chatSide, c.handoffs);
chatSideRouter.get('/conversations/:conversationId/control', ...chatSide, c.getControl);
chatSideRouter.post('/conversations/:conversationId/request-human', ...chatSide, c.requestHuman);
chatSideRouter.post('/conversations/:conversationId/back-to-bot', ...chatSide, c.backToBot);
chatSideRouter.post('/conversations/:conversationId/take-over', ...chatSide, c.takeOver);
chatSideRouter.post('/conversations/:conversationId/hand-back', ...chatSide, c.handBack);
chatSideRouter.post('/conversations/:conversationId/assign', ...chatSide, c.assign);

import { Router } from 'express';
import { isAuthenticated } from '../../middleware/auth.middleware.js';
import * as C from './webhooks.controller.js';

/** /api/webhooks/endpoints — outgoing webhook management (own endpoints only). */
export const webhookEndpointsRouter = Router();
webhookEndpointsRouter.use(isAuthenticated);

webhookEndpointsRouter.get('/', C.listEndpoints);
webhookEndpointsRouter.post('/', C.createEndpoint);
webhookEndpointsRouter.get('/:id', C.getEndpoint);
webhookEndpointsRouter.patch('/:id', C.updateEndpoint);
webhookEndpointsRouter.delete('/:id', C.deleteEndpoint);
webhookEndpointsRouter.post('/:id/rotate-secret', C.rotateSecret);
webhookEndpointsRouter.post('/:id/test', C.testEndpoint);
webhookEndpointsRouter.get('/:id/deliveries', C.listDeliveries);
webhookEndpointsRouter.post('/:id/deliveries/:deliveryId/redeliver', C.redeliverDelivery);

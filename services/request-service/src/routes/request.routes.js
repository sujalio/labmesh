import { Router } from 'express';
import { createRequestController } from '../controllers/request.controller.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';
import { ROLES } from '../constants/request.js';

export function createRequestRouter({ requestService, jwtSecret, tokenRevocationStore }) {
  const router = Router();
  const controller = createRequestController(requestService);
  const authenticate = createAuthenticateMiddleware({ jwtSecret, tokenRevocationStore });

  router.post('/', authenticate, controller.create);
  router.post('/:id/schedule', authenticate, requireRole(ROLES.ADMIN), controller.schedule);
  router.get('/', authenticate, controller.list);
  router.get('/:id', authenticate, controller.getById);
  router.patch('/:id', authenticate, controller.update);
  router.delete('/:id', authenticate, controller.remove);

  return router;
}

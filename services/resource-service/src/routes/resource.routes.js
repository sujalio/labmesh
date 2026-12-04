import { Router } from 'express';
import { ROLES } from '../constants/resource.js';
import { createResourceController } from '../controllers/resource.controller.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';

export function createResourceRouter({ resourceService, jwtSecret, tokenRevocationStore }) {
  const router = Router();
  const controller = createResourceController(resourceService);
  const authenticate = createAuthenticateMiddleware({ jwtSecret, tokenRevocationStore });
  const adminOnly = requireRole(ROLES.ADMIN);

  router.post('/', authenticate, adminOnly, controller.create);
  router.get('/', authenticate, controller.list);
  router.get('/:id', authenticate, controller.getById);
  router.patch('/:id', authenticate, adminOnly, controller.update);
  router.delete('/:id', authenticate, adminOnly, controller.remove);

  return router;
}

import { Router } from 'express';
import { createRequestController } from '../controllers/request.controller.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';

export function createRequestRouter({ requestService, jwtSecret }) {
  const router = Router();
  const controller = createRequestController(requestService);
  const authenticate = createAuthenticateMiddleware({ jwtSecret });

  router.post('/', authenticate, controller.create);
  router.get('/', authenticate, controller.list);
  router.get('/:id', authenticate, controller.getById);
  router.patch('/:id', authenticate, controller.update);
  router.delete('/:id', authenticate, controller.remove);

  return router;
}

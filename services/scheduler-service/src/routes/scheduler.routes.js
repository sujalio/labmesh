import { Router } from 'express';
import { ROLES } from '../constants/scheduler.js';
import { createSchedulerController } from '../controllers/scheduler.controller.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';

export function createSchedulerRouter({ schedulerService, jwtSecret, tokenRevocationStore }) {
  const router = Router();
  const controller = createSchedulerController(schedulerService);
  const authenticate = createAuthenticateMiddleware({ jwtSecret, tokenRevocationStore });
  const admin = requireRole(ROLES.ADMIN);
  router.post('/reservations', authenticate, admin, controller.create);
  router.get('/reservations', authenticate, controller.list);
  router.get('/reservations/:id', authenticate, controller.getById);
  router.patch('/reservations/:id', authenticate, controller.update);
  router.delete('/reservations/:id', authenticate, admin, controller.remove);
  return router;
}

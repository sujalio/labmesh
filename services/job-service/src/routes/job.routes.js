import { Router } from 'express';
import { createJobController } from '../controllers/job.controller.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';
import { ROLES } from '../constants/job.js';
import { createInternalAuth } from '../middleware/internal-auth.js';
export function createJobRouter({
  jobService,
  jwtSecret,
  tokenRevocationStore,
  internalServiceToken,
}) {
  const router = Router(),
    controller = createJobController(jobService),
    authenticate = createAuthenticateMiddleware({ jwtSecret, tokenRevocationStore });
  const internalAuth = createInternalAuth({ internalServiceToken });
  router.post('/internal/jobs/:id/start', internalAuth, controller.startInternal);
  router.post('/internal/jobs/:id/complete', internalAuth, controller.completeInternal);
  router.post('/jobs', authenticate, controller.create);
  router.post('/jobs/:id/dispatch', authenticate, requireRole(ROLES.ADMIN), controller.dispatch);
  router.post('/jobs/:id/enqueue', authenticate, requireRole(ROLES.ADMIN), controller.enqueue);
  router.get('/jobs', authenticate, controller.list);
  router.get('/jobs/:id', authenticate, controller.getById);
  router.patch('/jobs/:id', authenticate, controller.update);
  router.delete('/jobs/:id', authenticate, controller.remove);
  router.post('/', authenticate, controller.create);
  router.get('/', authenticate, controller.list);
  router.post('/:id/dispatch', authenticate, requireRole(ROLES.ADMIN), controller.dispatch);
  router.post('/:id/enqueue', authenticate, requireRole(ROLES.ADMIN), controller.enqueue);
  router.get('/:id', authenticate, controller.getById);
  router.patch('/:id', authenticate, controller.update);
  router.delete('/:id', authenticate, controller.remove);
  return router;
}

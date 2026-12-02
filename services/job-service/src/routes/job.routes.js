import { Router } from 'express';
import { createJobController } from '../controllers/job.controller.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
export function createJobRouter({ jobService, jwtSecret }) {
  const router = Router(),
    controller = createJobController(jobService),
    authenticate = createAuthenticateMiddleware({ jwtSecret });
  router.post('/jobs', authenticate, controller.create);
  router.get('/jobs', authenticate, controller.list);
  router.get('/jobs/:id', authenticate, controller.getById);
  router.patch('/jobs/:id', authenticate, controller.update);
  router.delete('/jobs/:id', authenticate, controller.remove);
  return router;
}

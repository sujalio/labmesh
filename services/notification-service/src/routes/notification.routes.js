import { Router } from 'express';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';
import { createNotificationController } from '../controllers/notification.controller.js';
export function createNotificationRouter({ service, jwtSecret, tokenRevocationStore }) {
  const r = Router(),
    c = createNotificationController(service),
    auth = createAuthenticateMiddleware({ jwtSecret, tokenRevocationStore });
  r.use(auth);
  r.get('/', c.list);
  r.get('/:id', c.get);
  r.post('/', requireRole('admin'), c.create);
  r.patch('/:id', c.update);
  return r;
}

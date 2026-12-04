import { Router } from 'express';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';
import { createAuditController } from '../controllers/audit.controller.js';
export function createAuditRouter({ service, jwtSecret, tokenRevocationStore }) {
  const r = Router(),
    c = createAuditController(service);
  r.use(createAuthenticateMiddleware({ jwtSecret, tokenRevocationStore }), requireRole('admin'));
  r.get('/', c.list);
  r.get('/:id', c.get);
  r.post('/', c.create);
  return r;
}

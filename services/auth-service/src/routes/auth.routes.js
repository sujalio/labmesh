import { Router } from 'express';
import { ROLES } from '../constants/roles.js';
import { createAuthController } from '../controllers/auth.controller.js';
import { createAuthenticateMiddleware } from '../middleware/authenticate.js';
import { requireRole } from '../middleware/authorize.js';

export function createAuthRouter({ authService, jwtSecret, tokenRepository }) {
  const router = Router();
  const controller = createAuthController(authService);
  const authenticate = createAuthenticateMiddleware({ jwtSecret, tokenRepository });
  router.post('/signup', controller.signup);
  router.post('/login', controller.login);
  router.post('/refresh', controller.refresh);
  router.post('/logout', authenticate, controller.logout);
  router.get('/me', authenticate, controller.me);
  router.get('/admin/users', authenticate, requireRole(ROLES.ADMIN), controller.users);
  router.patch(
    '/admin/users/:id/role',
    authenticate,
    requireRole(ROLES.ADMIN),
    controller.updateRole
  );
  return router;
}

import { Router } from 'express';
import { getLiveness, createReadinessController } from '../controllers/health.controller.js';

export function createHealthRouter(options = {}) {
  const router = Router();
  router.get('/live', getLiveness);
  router.get('/ready', createReadinessController(options.dbChecker, options.readinessTimeoutMs));
  return router;
}

import { Router } from 'express';
import { getLiveness, createReadinessController } from '../controllers/health.controller.js';

/**
 * Creates health routes router.
 *
 * @param {object} [options]
 * @param {Function} [options.dbChecker] - Custom database readiness checker
 * @param {number} [options.readinessTimeoutMs] - Readiness timeout in ms
 * @returns {import('express').Router}
 */
export function createHealthRouter(options = {}) {
  const router = Router();

  router.get('/live', getLiveness);
  router.get(
    '/ready',
    createReadinessController(options.dbChecker, options.readinessTimeoutMs, options.redisChecker)
  );

  return router;
}

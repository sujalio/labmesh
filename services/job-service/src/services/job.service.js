import {
  JOB_STATUSES,
  ROLES,
  TERMINAL_JOB_STATUSES,
  RETRYABLE_JOB_STATUSES,
} from '../constants/job.js';
import {
  validateCreateJobInput,
  validateUpdateJobInput,
  validateListJobsQuery,
  validateDispatchJobInput,
} from '../validators/job.validator.js';
import { AppError } from '../utils/app-error.js';
const notFound = () => new AppError('JOB_NOT_FOUND', 'Job not found', 404);
const forbidden = () => new AppError('FORBIDDEN', 'Insufficient permissions', 403);
const transition = () =>
  new AppError('INVALID_STATUS_TRANSITION', 'Invalid job status transition', 409);
const transitions = {
  SUBMITTED: [JOB_STATUSES.QUEUED, JOB_STATUSES.CANCELLED],
  QUEUED: [JOB_STATUSES.RUNNING, JOB_STATUSES.CANCELLED],
  RUNNING: [
    JOB_STATUSES.COMPLETED,
    JOB_STATUSES.FAILED,
    JOB_STATUSES.CANCELLING,
    JOB_STATUSES.UNCERTAIN,
  ],
  CANCELLING: [JOB_STATUSES.CANCELLED, JOB_STATUSES.FAILED, JOB_STATUSES.UNCERTAIN],
  FAILED: [JOB_STATUSES.QUEUED],
  UNCERTAIN: [JOB_STATUSES.QUEUED],
};
export function createJobService({ jobRepository, workerClient, eventPublisher, jobQueue }) {
  async function publish(eventType, job, auth, extra = {}) {
    try {
      await eventPublisher?.publish(eventType, {
        entityType: 'job',
        entityId: String(job.id),
        userId: String(job.userId),
        actorUserId: auth?.userId ? String(auth.userId) : null,
        reservationId: job.reservationId,
        jobType: job.jobType,
        ...extra,
      });
    } catch {}
  }
  return {
    async enqueueJob(auth, id, rawBody) {
      if (auth.role !== ROLES.ADMIN) throw forbidden();
      const input = validateDispatchJobInput(rawBody);
      const existing = await jobRepository.findById(id);
      if (!existing) throw notFound();
      const retry = [JOB_STATUSES.FAILED, JOB_STATUSES.UNCERTAIN].includes(existing.status);
      if (retry && existing.retrySafe !== true)
        throw new AppError('JOB_NOT_RETRY_SAFE', 'Job is not marked retrySafe for retry', 409);
      if (![JOB_STATUSES.SUBMITTED, JOB_STATUSES.QUEUED].includes(existing.status) && !retry)
        throw transition();
      if (!jobQueue)
        throw new AppError('JOB_QUEUE_UNAVAILABLE', 'Job queue is temporarily unavailable', 503);
      const updated = await jobRepository.updateById(id, {
        status: JOB_STATUSES.QUEUED,
        currentAttemptId: null,
      });
      if (!updated) throw notFound();
      const payload = {
        jobId: String(updated.id),
        reservationId: updated.reservationId,
        jobType: updated.jobType,
        parameters: updated.parameters,
        retrySafe: updated.retrySafe,
        durationMs: input.durationMs,
        simulateFailure: input.simulateFailure,
      };
      const routingKey = retry ? 'job.retry' : 'job.execute';
      try {
        await (retry ? jobQueue.publishRetryJob(payload) : jobQueue.publishExecuteJob(payload));
      } catch {
        throw new AppError('JOB_QUEUE_UNAVAILABLE', 'Job queue is temporarily unavailable', 503);
      }
      await publish('JOB_QUEUED', updated, auth);
      return { job: updated, queued: true, routingKey };
    },
    async startJobAttempt(id) {
      const existing = await jobRepository.findById(id);
      if (!existing) throw notFound();
      if (existing.status !== JOB_STATUSES.QUEUED) throw transition();
      const attemptCount = existing.attemptCount + 1;
      const job = await jobRepository.updateById(id, {
        status: JOB_STATUSES.RUNNING,
        attemptCount,
        currentAttemptId: `attempt-${attemptCount}`,
      });
      if (!job) throw notFound();
      return { job };
    },
    async completeJobAttempt(id, rawBody) {
      const existing = await jobRepository.findById(id);
      if (!existing) throw notFound();
      if (
        existing.status !== JOB_STATUSES.RUNNING ||
        existing.currentAttemptId !== rawBody.attemptId
      )
        throw transition();
      if (!['SUCCEEDED', 'FAILED'].includes(rawBody.status))
        throw new AppError('VALIDATION_ERROR', 'status must be SUCCEEDED or FAILED', 400);
      const job = await jobRepository.updateById(id, {
        status: rawBody.status === 'SUCCEEDED' ? JOB_STATUSES.COMPLETED : JOB_STATUSES.FAILED,
        currentAttemptId: null,
      });
      if (!job) throw notFound();
      await publish(rawBody.status === 'SUCCEEDED' ? 'JOB_COMPLETED' : 'JOB_FAILED', job, null, {
        attemptCount: job.attemptCount,
      });
      return { job };
    },
    async dispatchJob(auth, id, rawBody) {
      if (auth.role !== ROLES.ADMIN) throw forbidden();
      if (!workerClient)
        throw new AppError('WORKER_UNAVAILABLE', 'Execution worker failed to run task', 502);
      const input = validateDispatchJobInput(rawBody);
      const existing = await jobRepository.findById(id);
      if (!existing) throw notFound();
      if (![JOB_STATUSES.SUBMITTED, JOB_STATUSES.QUEUED].includes(existing.status))
        throw transition();
      const nextAttemptCount = existing.attemptCount + 1;
      const nextAttemptId = `attempt-${nextAttemptCount}`;
      const running = await jobRepository.updateById(id, {
        status: JOB_STATUSES.RUNNING,
        attemptCount: nextAttemptCount,
        currentAttemptId: nextAttemptId,
      });
      if (!running) throw notFound();
      let result;
      let failure;
      try {
        result = await workerClient.runTask({
          payload: {
            jobId: existing.id,
            attemptId: nextAttemptId,
            jobType: existing.jobType,
            parameters: existing.parameters,
            ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
            simulateFailure: input.simulateFailure,
          },
        });
      } catch (error) {
        failure = error;
      }
      const job = await jobRepository.updateById(id, {
        status: result?.status === 'SUCCEEDED' ? JOB_STATUSES.COMPLETED : JOB_STATUSES.FAILED,
        currentAttemptId: null,
      });
      if (!job) throw notFound();
      if (job.status === JOB_STATUSES.COMPLETED || job.status === JOB_STATUSES.FAILED)
        await publish(
          job.status === JOB_STATUSES.COMPLETED ? 'JOB_COMPLETED' : 'JOB_FAILED',
          job,
          auth,
          { attemptCount: job.attemptCount }
        );
      if (failure) throw failure;
      return { job, execution: result };
    },
    async createJob(auth, rawBody) {
      const input = validateCreateJobInput(rawBody);
      const job = await jobRepository.create({
        ...input,
        userId: String(auth.userId),
        status: JOB_STATUSES.SUBMITTED,
        attemptCount: 0,
        currentAttemptId: null,
      });
      await publish('JOB_SUBMITTED', job, auth);
      return { job };
    },
    async listJobs(auth, rawQuery) {
      const filter = validateListJobsQuery(rawQuery);
      if (auth.role !== ROLES.ADMIN) filter.userId = String(auth.userId);
      return jobRepository.findAll(filter);
    },
    async getJobById(auth, id) {
      const job = await jobRepository.findById(id);
      if (!job) throw notFound();
      if (auth.role !== ROLES.ADMIN && String(job.userId) !== String(auth.userId))
        throw forbidden();
      return { job };
    },
    async updateJob(auth, id, rawBody) {
      const patch = validateUpdateJobInput(rawBody);
      const existing = await jobRepository.findById(id);
      if (!existing) throw notFound();
      if (auth.role !== ROLES.ADMIN && String(existing.userId) !== String(auth.userId))
        throw forbidden();
      if (TERMINAL_JOB_STATUSES.includes(existing.status)) throw transition();
      const nextPatch = { ...patch };
      if (auth.role !== ROLES.ADMIN) {
        if (
          patch.status === JOB_STATUSES.CANCELLED &&
          [JOB_STATUSES.SUBMITTED, JOB_STATUSES.QUEUED].includes(existing.status) &&
          Object.keys(patch).length === 1
        ) {
          nextPatch.currentAttemptId = null;
        } else if (
          existing.status === JOB_STATUSES.SUBMITTED &&
          Object.keys(patch).length === 1 &&
          patch.parameters !== undefined
        ) {
          // Submitted jobs may update their parameters before queueing.
        } else throw forbidden();
      } else if (patch.status !== undefined) {
        if (!transitions[existing.status]?.includes(patch.status)) throw transition();
        if (
          RETRYABLE_JOB_STATUSES.includes(existing.status) &&
          patch.status === JOB_STATUSES.QUEUED &&
          existing.retrySafe !== true
        )
          throw new AppError('JOB_NOT_RETRY_SAFE', 'Job is not marked retrySafe for retry', 409);
        if (patch.status === JOB_STATUSES.RUNNING) {
          const count = existing.attemptCount + 1;
          nextPatch.attemptCount = count;
          nextPatch.currentAttemptId = patch.currentAttemptId || `attempt-${count}`;
        }
        if (
          [JOB_STATUSES.COMPLETED, JOB_STATUSES.CANCELLED].includes(patch.status) &&
          patch.currentAttemptId === undefined
        )
          nextPatch.currentAttemptId = null;
      }
      const job = await jobRepository.updateById(id, nextPatch);
      if (!job) throw notFound();
      if (
        auth.role === ROLES.ADMIN &&
        existing.status === JOB_STATUSES.RUNNING &&
        patch.status === JOB_STATUSES.CANCELLING &&
        jobQueue
      )
        await jobQueue.publishCancelJob({ jobId: String(job.id) }).catch(() => undefined);
      if (patch.status === JOB_STATUSES.QUEUED && existing.status !== JOB_STATUSES.QUEUED)
        await publish('JOB_QUEUED', job, auth);
      else if (
        patch.status === JOB_STATUSES.COMPLETED &&
        existing.status !== JOB_STATUSES.COMPLETED
      )
        await publish('JOB_COMPLETED', job, auth, { attemptCount: job.attemptCount });
      else if (patch.status === JOB_STATUSES.FAILED && existing.status !== JOB_STATUSES.FAILED)
        await publish('JOB_FAILED', job, auth, { attemptCount: job.attemptCount });
      else if (
        patch.status === JOB_STATUSES.CANCELLED &&
        existing.status !== JOB_STATUSES.CANCELLED
      )
        await publish('JOB_CANCELLED', job, auth);
      return { job };
    },
    async deleteJob(auth, id) {
      const existing = await jobRepository.findById(id);
      if (!existing) throw notFound();
      if (auth.role !== ROLES.ADMIN) {
        if (String(existing.userId) !== String(auth.userId)) throw forbidden();
        if (![JOB_STATUSES.SUBMITTED, JOB_STATUSES.CANCELLED].includes(existing.status))
          throw new AppError(
            'INVALID_DELETE_STATE',
            'Only SUBMITTED or CANCELLED jobs can be deleted',
            409
          );
      }
      if (!(await jobRepository.deleteById(id))) throw notFound();
      return { deleted: true, id };
    },
  };
}

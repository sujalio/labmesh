export function createJobController(jobService) {
  const handle =
    (action, statusCode = 200) =>
    async (req, res, next) => {
      try {
        res.status(statusCode).json({ status: 'ok', data: await action(req) });
      } catch (error) {
        next(error);
      }
    };
  return {
    create: handle((req) => jobService.createJob(req.auth, req.body), 201),
    dispatch: handle((req) => jobService.dispatchJob(req.auth, req.params.id, req.body)),
    enqueue: handle((req) => jobService.enqueueJob(req.auth, req.params.id, req.body), 202),
    startInternal: handle((req) => jobService.startJobAttempt(req.params.id)),
    completeInternal: handle((req) => jobService.completeJobAttempt(req.params.id, req.body)),
    list: handle((req) => jobService.listJobs(req.auth, req.query)),
    getById: handle((req) => jobService.getJobById(req.auth, req.params.id)),
    update: handle((req) => jobService.updateJob(req.auth, req.params.id, req.body)),
    remove: handle((req) => jobService.deleteJob(req.auth, req.params.id)),
  };
}

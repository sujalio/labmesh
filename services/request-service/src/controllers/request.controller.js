export function createRequestController(requestService) {
  const handle =
    (action, statusCode = 200) =>
    async (req, res, next) => {
      try {
        const data = await action(req);
        res.status(statusCode).json({ status: 'ok', data });
      } catch (error) {
        next(error);
      }
    };

  return {
    create: handle((req) => requestService.createRequest(req.auth, req.body), 201),
    schedule: handle((req) =>
      requestService.scheduleRequest(
        req.auth,
        req.params.id,
        req.body,
        req.get('Authorization')?.slice(7)
      )
    ),
    list: handle((req) => requestService.listRequests(req.auth, req.query)),
    getById: handle((req) => requestService.getRequestById(req.auth, req.params.id)),
    update: handle((req) => requestService.updateRequest(req.auth, req.params.id, req.body)),
    remove: handle((req) => requestService.deleteRequest(req.auth, req.params.id)),
  };
}

export function createResourceController(resourceService) {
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
    create: handle((req) => resourceService.createResource(req.body, req.auth?.userId), 201),
    list: handle((req) => resourceService.listResources(req.query)),
    getById: handle((req) => resourceService.getResourceById(req.params.id)),
    update: handle((req) =>
      resourceService.updateResource(req.params.id, req.body, req.auth?.userId)
    ),
    remove: handle((req) => resourceService.deleteResource(req.params.id, req.auth?.userId)),
  };
}

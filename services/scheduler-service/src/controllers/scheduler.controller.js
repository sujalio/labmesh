export function createSchedulerController(schedulerService) {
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
    create: handle((req) => schedulerService.createReservation(req.body, req.auth), 201),
    list: handle((req) => schedulerService.listReservations(req.auth, req.query)),
    getById: handle((req) => schedulerService.getReservationById(req.auth, req.params.id)),
    update: handle((req) => schedulerService.updateReservation(req.auth, req.params.id, req.body)),
    remove: handle((req) => schedulerService.deleteReservation(req.auth, req.params.id)),
  };
}

export function createNotificationController(service) {
  const wrap =
    (fn, status = 200) =>
    (req, res, next) =>
      Promise.resolve(fn(req))
        .then((data) => res.status(status).json({ status: 'ok', data }))
        .catch(next);
  return {
    list: wrap((r) => service.listNotifications(r.auth, r.query)),
    get: wrap((r) => service.getNotificationById(r.auth, r.params.id)),
    create: wrap((r) => service.createNotification(r.body), 201),
    update: wrap((r) => service.updateNotification(r.auth, r.params.id, r.body)),
  };
}

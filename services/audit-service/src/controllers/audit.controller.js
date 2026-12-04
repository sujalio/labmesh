export function createAuditController(s) {
  const w =
    (fn, n = 200) =>
    (q, r, next) =>
      Promise.resolve(fn(q))
        .then((d) => r.status(n).json({ status: 'ok', data: d }))
        .catch(next);
  return {
    list: w((q) => s.listAuditLogs(q.query)),
    get: w((q) => s.getAuditLogById(q.params.id)),
    create: w((q) => s.createAuditLog(q.body), 201),
  };
}

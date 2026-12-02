const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next);

export function createAuthController(authService) {
  return {
    signup: asyncRoute(async (req, res) =>
      res.status(201).json({ status: 'ok', data: await authService.signup(req.body) })
    ),
    login: asyncRoute(async (req, res) =>
      res.status(200).json({ status: 'ok', data: await authService.login(req.body) })
    ),
    refresh: asyncRoute(async (req, res) =>
      res.status(200).json({ status: 'ok', data: await authService.refresh(req.body) })
    ),
    logout: asyncRoute(async (req, res) =>
      res
        .status(200)
        .json({ status: 'ok', data: await authService.logout({ auth: req.auth, body: req.body }) })
    ),
    me: asyncRoute(async (req, res) =>
      res
        .status(200)
        .json({ status: 'ok', data: await authService.getCurrentUser(req.auth.userId) })
    ),
    users: asyncRoute(async (req, res) =>
      res.status(200).json({ status: 'ok', data: await authService.listUsers(req.query) })
    ),
    updateRole: asyncRoute(async (req, res) =>
      res.status(200).json({
        status: 'ok',
        data: await authService.updateUserRole({
          actorUserId: req.auth.userId,
          targetUserId: req.params.id,
          role: req.body?.role,
        }),
      })
    ),
  };
}

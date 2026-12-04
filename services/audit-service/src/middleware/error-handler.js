export function errorHandler(err, _req, res, _next) {
  const s =
      err.type === 'entity.parse.failed'
        ? 400
        : err.type === 'entity.too.large'
          ? 413
          : err.statusCode || 500,
    c =
      err.type === 'entity.parse.failed'
        ? 'INVALID_JSON'
        : err.type === 'entity.too.large'
          ? 'PAYLOAD_TOO_LARGE'
          : s >= 500
            ? 'INTERNAL_SERVER_ERROR'
            : err.code || 'BAD_REQUEST';
  res.status(s).json({
    error: {
      code: c,
      message: s >= 500 ? 'An unexpected internal server error occurred' : err.message,
    },
  });
}

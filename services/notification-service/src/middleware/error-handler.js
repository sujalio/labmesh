export function errorHandler(err, _req, res, _next) {
  const status =
    err.type === 'entity.parse.failed'
      ? 400
      : err.type === 'entity.too.large'
        ? 413
        : err.statusCode || 500;
  const code =
    err.type === 'entity.parse.failed'
      ? 'INVALID_JSON'
      : err.type === 'entity.too.large'
        ? 'PAYLOAD_TOO_LARGE'
        : status >= 500
          ? 'INTERNAL_SERVER_ERROR'
          : err.code || 'BAD_REQUEST';
  res.status(status).json({
    error: {
      code,
      message: status >= 500 ? 'An unexpected internal server error occurred' : err.message,
    },
  });
}

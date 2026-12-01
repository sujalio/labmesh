import app from './app.js';

const port = Number(process.env.PORT || '3005');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}

const server = app.listen(port, '0.0.0.0', () => {
  console.log('notification-service listening on port ' + port);
});

function shutdown() {
  server.close((error) => {
    if (error) {
      console.error('HTTP server shutdown failed:', error.message);
      process.exitCode = 1;
    }
  });
}

process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

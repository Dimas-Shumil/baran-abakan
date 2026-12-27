'use strict';

const { readConfig } = require('./config/env');
const { createApp } = require('./app');

function main() {
  const config = readConfig();
  const app = createApp({ config });
  const server = app.listen(config.port, config.host, () => {
    console.info(JSON.stringify({
      event: 'server_started', host: config.host, port: config.port, environment: config.nodeEnv
    }));
  });

  server.on('error', err => {
    console.error(JSON.stringify({ event: 'server_start_failed', code: err.code || 'UNKNOWN' }));
    process.exitCode = 1;
  });

  let stopping = false;
  function shutdown(signal) {
    if (stopping) return;
    stopping = true;
    console.info(JSON.stringify({ event: 'shutdown', signal }));
    const timeout = setTimeout(() => {
      server.closeAllConnections();
      process.exit(1);
    }, 10000);
    timeout.unref();
    server.close(err => {
      clearTimeout(timeout);
      process.exitCode = err ? 1 : 0;
    });
  }

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  return server;
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(JSON.stringify({ event: 'configuration_error', message: err.message }));
    process.exitCode = 1;
  }
}

module.exports = { main };

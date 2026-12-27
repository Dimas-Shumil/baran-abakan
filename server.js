'use strict';

const { readConfig } = require('./config/env');
const { createDatabase } = require('./config/database');
const { createApp } = require('./app');

function main() {
  const config = readConfig();
  const database = createDatabase(config);
  const app = createApp({ config, database });
  const server = app.listen(config.port, config.host, () => {
    console.info(JSON.stringify({
      event: 'server_started', host: config.host, port: config.port, environment: config.nodeEnv
    }));
  });
  let stopping = false;
  function shutdown(signal, failed = false) {
    if (stopping) return;
    stopping = true;
    database.stop();
    console.info(JSON.stringify({ event: 'shutdown', signal }));
    const timeout = setTimeout(() => {
      server.closeAllConnections();
      process.exit(1);
    }, 10000);
    timeout.unref();
    server.close(async err => {
      let code = failed || (err && err.code !== 'ERR_SERVER_NOT_RUNNING') ? 1 : 0;
      try { await database.close(); } catch { code = 1; }
      clearTimeout(timeout);
      process.exitCode = code;
      process.removeListener('SIGINT', onInt);
      process.removeListener('SIGTERM', onTerm);
    });
  }
  const onInt = () => shutdown('SIGINT');
  const onTerm = () => shutdown('SIGTERM');
  process.once('SIGINT', onInt);
  process.once('SIGTERM', onTerm);
  server.on('error', () => {
    console.error(JSON.stringify({ event: 'server_start_failed' }));
    shutdown('SERVER_ERROR', true);
  });
  return server;
}
if (require.main === module) {
  try { main(); } catch {
    console.error(JSON.stringify({ event: 'configuration_error' }));
    process.exitCode = 1;
  }
}
module.exports = { main };

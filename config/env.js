'use strict';

// Единая конфигурация приложения. База данных подключается на следующем этапе.
function readConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new Error('NODE_ENV должен быть development, test или production');
  }

  const rawPort = env.PORT || '3101';
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT должен быть целым числом от 1 до 65535');
  }

  return Object.freeze({
    nodeEnv,
    port,
    host: '127.0.0.1',
    demoEnabled: nodeEnv !== 'production'
  });
}

module.exports = { readConfig };

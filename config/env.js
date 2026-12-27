'use strict';

const { validateTarget, targets } = require('./database-safety');

// Единая конфигурация приложения.
function readConfig(env = process.env, { adminPreview = false } = {}) {
  const nodeEnv = env.NODE_ENV || 'development';
  if (!['development', 'test', 'production'].includes(nodeEnv)) {
    throw new Error('NODE_ENV должен быть development, test или production');
  }

  const rawPort = env.PORT || '3101';
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT должен быть целым числом от 1 до 65535');
  }

  const appEnv = env.APP_ENV || nodeEnv;
  if (!Object.hasOwn(targets, appEnv) ||
      (nodeEnv === 'test' && appEnv !== 'test') ||
      (appEnv === 'test' && nodeEnv !== 'test') ||
      (nodeEnv === 'production' && !['production', 'acceptance'].includes(appEnv))) {
    throw new Error('Invalid APP_ENV / NODE_ENV combination');
  }
  function integer(key, fallback, min, max) {
    const raw = env[key] ?? String(fallback);
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw)) || Number(raw)<min || Number(raw)>max) {
      throw new Error('Invalid '+key);
    }
    return Number(raw);
  }
  const database = env.DATABASE_URL ? Object.freeze({
    url: env.DATABASE_URL,
    target: validateTarget(appEnv, env.DATABASE_URL),
    max: integer('DB_POOL_MAX', 5, 1, 50),
    connectionTimeoutMillis: integer('DB_CONNECT_TIMEOUT_MS', 5000, 100, 30000),
    idleTimeoutMillis: integer('DB_IDLE_TIMEOUT_MS', 30000, 100, 120000),
    statement_timeout: integer('DB_STATEMENT_TIMEOUT_MS', 10000, 100, 60000)
  }) : null;

  let auth;
  if (env.AUTH_SESSION_SECRET || env.AUTH_ORIGIN) {
    if (!/^[a-f0-9]{64,}$/i.test(env.AUTH_SESSION_SECRET || '') || env.AUTH_SESSION_SECRET.length % 2 !== 0 || !database) throw new Error('Invalid auth secret or database');
    let origin;
    try { origin = new URL(env.AUTH_ORIGIN); } catch { throw new Error('Invalid AUTH_ORIGIN'); }
    const secure = nodeEnv === 'production';
    if (origin.origin !== env.AUTH_ORIGIN || origin.username || origin.password ||
        (secure ? origin.protocol !== 'https:' : !['http:', 'https:'].includes(origin.protocol) || !['localhost','127.0.0.1'].includes(origin.hostname) || Number(origin.port || (origin.protocol === 'https:' ? 443 : 80)) !== port)) throw new Error('Invalid AUTH_ORIGIN');
    auth = Object.freeze({ secret: env.AUTH_SESSION_SECRET, origin: origin.origin, secure: origin.protocol === 'https:' });
  }

  const bookingSecret = env.BOOKING_RATE_SECRET || auth?.secret;
  if (bookingSecret && !/^(?:[a-f0-9]{2}){32,}$/i.test(bookingSecret)) throw new Error('Invalid booking rate secret');
  return Object.freeze({
    booking: Object.freeze({ secret: bookingSecret, enabled: !!bookingSecret && appEnv !== 'production' }),
    ...(auth ? { auth } : {}),
    nodeEnv,
    appEnv,
    database,
    port,
    host: '127.0.0.1',
    demoEnabled: nodeEnv !== 'production' && appEnv !== 'acceptance',
    adminPreview: !auth && adminPreview === true && nodeEnv === 'development' && appEnv === 'development'
  });
}

module.exports = { readConfig };

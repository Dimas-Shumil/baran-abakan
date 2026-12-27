'use strict';

const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');

// В журналы не передаются URL, тела запросов, телефоны, заголовки и секреты.
function requestContext(logger = console) {
  return (req, res, next) => {
    const started = performance.now();
    req.requestId = randomUUID();
    res.setHeader('X-Request-Id', req.requestId);

    res.once('finish', () => {
      logger.info(JSON.stringify({
        event: 'http_request',
        requestId: req.requestId,
        method: req.method,
        status: res.statusCode,
        durationMs: Math.round(performance.now() - started)
      }));
    });

    next();
  };
}

module.exports = { requestContext };

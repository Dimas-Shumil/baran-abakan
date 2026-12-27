'use strict';

function isApi(req) {
  return req.path === '/api' || req.path.startsWith('/api/');
}

function sendError(req, res, status, code, message) {
  res.setHeader('Cache-Control', 'no-store');
  if (isApi(req)) {
    return res.status(status).json({ error: { code, message, requestId: req.requestId } });
  }
  return res.status(status).type('text/plain').send(message);
}

function notFound(req, res) {
  return sendError(req, res, 404, 'NOT_FOUND', 'Not found');
}

function methodNotAllowed(req, res) {
  res.setHeader('Allow', 'GET, HEAD');
  return sendError(req, res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed');
}

function errorHandler(logger = console) {
  return (err, req, res, next) => {
    if (res.headersSent) return next(err);

    const status = Number(err.status || err.statusCode);
    if (err instanceof URIError || status === 400) {
      return sendError(req, res, 400, 'BAD_REQUEST', 'Bad request');
    }
    if (status === 404) return notFound(req, res);
    if (status === 403) return sendError(req, res, 403, 'FORBIDDEN', 'Forbidden');
    if (status === 413) return sendError(req, res, 413, 'PAYLOAD_TOO_LARGE', 'Payload too large');

    // Не логируем сообщение/stack исключения: они могут содержать данные запроса.
    logger.error(JSON.stringify({ event: 'http_error', requestId: req.requestId, status: 500 }));
    return sendError(req, res, 500, 'INTERNAL_ERROR', 'Internal server error');
  };
}

module.exports = { notFound, methodNotAllowed, errorHandler };

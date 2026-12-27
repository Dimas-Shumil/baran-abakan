'use strict';

const path = require('node:path');
const express = require('express');
const ejs = require('ejs');
const helmet = require('helmet');
const { readConfig } = require('./config/env');
const { requestContext } = require('./middleware/request-context');
const { notFound, methodNotAllowed, errorHandler } = require('./middleware/errors');
const { publicRoutes } = require('./routes/public.routes');

function createApp({ config = readConfig(), logger = console, database = null } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('case sensitive routing', true);
  app.set('strict routing', true);
  // Доверие к прокси включается отдельно при настройке Nginx.
  app.set('trust proxy', false);

  // Подготовка SSR. Текущие HTML выдаются без изменения; динамические
  // шаблоны подключаются по мере реализации соответствующих модулей.
  app.set('views', path.join(__dirname, 'components'));
  app.set('view engine', 'ejs');
  app.engine('ejs', ejs.renderFile);

  app.use(requestContext(logger));
  app.use(helmet({
    strictTransportSecurity: config.nodeEnv === 'production' ? undefined : false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        frameSrc: ['https://yandex.ru'],
        objectSrc: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: null
      }
    }
  }));

  // До приёмки прототип не должен попадать в поисковую выдачу.
  app.use((req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });

  // Проверка доступности процесса не зависит от БД.
  app.get('/health', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ status: 'ok', service: 'limerick-baran' });
  });
  app.all('/health', methodNotAllowed);
  app.get('/ready', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    let ready = false;
    try { ready = !!(database && await database.ready()); } catch { /* Без деталей подключения. */ }
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready', service: 'limerick-baran' });
  });
  app.all('/ready', methodNotAllowed);

  // Защищённые HTML пока вообще не доступны по HTTP.
  // API бронирования и административные маршруты намеренно отсутствуют.
  app.use(publicRoutes(__dirname, config));
  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}

module.exports = { createApp };

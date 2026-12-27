'use strict';

const path = require('node:path');
const express = require('express');
const ejs = require('ejs');
const helmet = require('helmet');
const { readConfig } = require('./config/env');
const { requestContext } = require('./middleware/request-context');
const { notFound, methodNotAllowed, errorHandler } = require('./middleware/errors');
const { publicPublicationRoutes } = require('./routes/publications.routes');
const { bookingRoutes } = require('./routes/bookings.routes');
const { publicBookingRoutes } = require('./routes/booking-foundation.routes');
const { publicContentRoutes } = require('./routes/public-content.routes');
const { publicRoutes } = require('./routes/public.routes');
const { adminRoutes } = require('./routes/admin.routes');
const { adminAuthRoutes } = require('./routes/admin-auth.routes');

function createApp({ config = readConfig(), logger = console, database = null } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('case sensitive routing', true);
  app.set('strict routing', true);
  // Доверие к прокси включается отдельно при настройке Nginx.
  app.set('trust proxy', config.auth?.secure && config.nodeEnv === 'production' ? 'loopback' : false);
  if (config.auth) app.locals.adminOrigin = config.auth.origin;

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

  // Настоящая авторизация исключает локальный режим предпросмотра.
  if (config.auth) {
    if (!database?.client) throw new Error('Admin authentication requires database');
    app.use(adminAuthRoutes(__dirname, config, database.client));
  } else {
    app.use(adminRoutes(__dirname, config));
  }
  app.use(publicPublicationRoutes(database?.client));
  app.use(publicBookingRoutes(database?.client,{acceptingBookings:!!config.booking?.enabled}));
  app.use(bookingRoutes(database,config.booking));
  if (database?.client) app.use(publicContentRoutes(__dirname, database.client));
  app.use(publicRoutes(__dirname, config));
  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}

module.exports = { createApp };

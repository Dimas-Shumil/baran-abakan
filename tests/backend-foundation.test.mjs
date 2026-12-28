import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const require = createRequire(import.meta.url);
const { createApp } = require('../app.js');
const { readConfig } = require('../config/env.js');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const logs = [];
const logger = { info: line => logs.push(JSON.parse(line)), error: line => logs.push(JSON.parse(line)) };
const servers = [];
let dev, prod;

async function start(nodeEnv) {
  const app = createApp({ config: readConfig({ NODE_ENV: nodeEnv }), logger });
  const server = app.listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  return 'http://127.0.0.1:' + server.address().port;
}

before(async () => {
  dev = await start('development');
  prod = await start('production');
});
after(async () => {
  await Promise.all(servers.map(server => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  })));
});

test('Конфигурация: безопасные значения и проверка окружения', () => {
  assert.deepEqual(readConfig({}), { booking: {enabled:false, secret:undefined}, nodeEnv: 'development', appEnv: 'development', database: null, port: 3101, host: '127.0.0.1', demoEnabled: true, adminPreview: false });
  assert.equal(readConfig({ NODE_ENV: 'production', PORT: '3110' }).demoEnabled, false);
  for (const PORT of ['0', '65536', '-1', '123x', '1e3', '3.5']) {
    assert.throws(() => readConfig({ PORT }), /PORT/);
  }
  assert.throws(() => readConfig({ NODE_ENV: 'staging' }), /NODE_ENV/);
});

test('Health check сообщает только о доступности процесса', async () => {
  const response = await fetch(dev + '/health');
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok', service: 'limerick-baran' });
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('Публичные HTML выдаются без изменений во всех существующих маршрутах', async () => {
  for (const [url, file] of Object.entries({
    '/': 'index.html', '/en/': 'en/index.html', '/events': 'events.html',
    '/en/events': 'en/events.html', '/promotions': 'promotions.html',
    '/news': 'news.html', '/privacy': 'privacy.html', '/en/privacy': 'en/privacy.html'
  })) {
    const response = await fetch(dev + url);
    assert.equal(response.status, 200, url);
    assert.match(response.headers.get('content-type'), /text\/html/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), await readFile(path.join(root, 'public', file)), url);
    assert.equal(response.headers.get('cache-control'), 'no-store');
  }
  const redirect = await fetch(dev + '/en', { redirect: 'manual' });
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('location'), '/en/');
});

test('HEAD и разрешённые CSS, JS, изображения, шрифты, PDF и переводы', async () => {
  for (const url of ['/site/css/main.min.css', '/site/scripts/main.js',
    '/site/img/booking/all.webp', '/site/fonts/manrope-regular.woff2',
    '/site/menu/kitchen.pdf', '/site/locales/ru/common.json']) {
    const response = await fetch(dev + url, { method: 'HEAD' });
    assert.equal(response.status, 200, url);
    assert.equal(await response.text(), '');
  }
});

test('Закрыты админка, секреты, Prisma, SCSS, исходные шаблоны и служебные файлы', async () => {
  for (const url of [
    '/admin', '/admin/login', '/admin-pages/login.html', '/admin-pages/dashboard.html',
    '/.env', '/.env.example', '/package.json', '/package-lock.json', '/server.js', '/app.js',
    '/prisma/schema.prisma', '/site/styles/main.scss', '/site/scripts/package.json',
    '/site/scripts/vendor/lenis-LICENSE.txt', '/components/header.html',
    '/public/index.html', '/tests/backend-foundation.test.mjs', '/site/css/',
    '/site/img/.gitkeep', '/config/env.js', '/demo-data/'
  ]) {
    const response = await fetch(dev + url, { redirect: 'manual' });
    assert.equal(response.status, 404, url);
  }
});

test('Закрыты кодированные обходы и запрещённые расширения', async () => {
  for (const rawPath of ['/site/scripts/%2e%2e/%2e%2e/server.js',
    '/site/scripts/%2e%2e%2f%2e%2e%2fserver.js', '/site/scripts/%5c..%5c..%5cserver.js',
    '/site/scripts/%70ackage.json', '/site/img/%2eanything.webp']) {
    const status = await new Promise((resolve, reject) => {
      const url = new URL(dev);
      http.get({ hostname: url.hostname, port: url.port, path: rawPath }, res => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      }).on('error', reject);
    });
    assert.ok([400, 403, 404].includes(status), rawPath + ': ' + status);
  }
});

test('Демонстрационные данные выдаются в development, но не в production', async () => {
  const response = await fetch(dev + '/demo-data/events.json');
  assert.equal(response.status, 200);
  assert.ok((await response.json()).every(event => event.demo === true));
  assert.equal((await fetch(prod + '/demo-data/events.json')).status, 404);
});

test('Заголовки безопасности не блокируют Яндекс Карты и не раскрывают Express', async () => {
  const response = await fetch(dev + '/');
  const csp = response.headers.get('content-security-policy');
  assert.match(csp, /frame-src https:\/\/yandex\.ru/);
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.doesNotMatch(csp, /upgrade-insecure-requests/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-powered-by'), null);
  assert.equal(response.headers.get('strict-transport-security'), null);
  assert.ok((await fetch(prod + '/')).headers.get('strict-transport-security'));
  assert.equal(response.headers.get('x-robots-tag'), 'noindex, nofollow');
});

test('API без БД не принимает реальную бронь и возвращает безопасную ошибку', async () => {
  const response = await fetch(dev + '/api/v1/bookings', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Private guest', phone: '+79991234567' })
  });
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: { code: 'BOOKING_UNAVAILABLE', message: 'Приём заявок временно недоступен.', requestId: response.headers.get('x-request-id') }
  });
  assert.equal(response.headers.get('cache-control'), 'no-store');
});

test('Методы HTTP ограничены для публичных ресурсов', async () => {
  for (const route of ['/', '/health', '/site/scripts/main.js', '/demo-data/events.json']) {
    const response = await fetch(dev + route, { method: 'POST' });
    assert.equal(response.status, 405, route);
    assert.equal(response.headers.get('allow'), 'GET, HEAD');
  }
});

test('Неизвестный маршрут и невалидная кодировка не раскрывают детали сервера', async () => {
  const missing = await fetch(dev + '/unknown');
  assert.equal(missing.status, 404);
  assert.equal(await missing.text(), 'Not found');
  const malformed = await fetch(dev + '/site/img/%ZZ.webp');
  assert.equal(malformed.status, 400);
  assert.equal(await malformed.text(), 'Bad request');
});

test('Идентификаторы запросов уникальны и журналы не содержат персональных данных', async () => {
  const first = await fetch(dev + '/health?phone=SECRET_PHONE', { headers: { 'X-Request-Id': 'fake' } });
  const second = await fetch(dev + '/health');
  const id = first.headers.get('x-request-id');
  assert.match(id, /^[0-9a-f-]{36}$/);
  assert.notEqual(id, second.headers.get('x-request-id'));
  assert.notEqual(id, 'fake');
  await first.text();
  await second.text();
  assert.ok(logs.some(entry => entry.requestId === id && entry.status === 200));
  const serialized = JSON.stringify(logs);
  assert.doesNotMatch(serialized, /SECRET_PHONE|Private guest|79991234567|fake/);
});

test('Необработанное исключение даёт безопасный JSON 500 и не раскрывает детали', async () => {
  const express = require('express');
  const { requestContext } = require('../middleware/request-context.js');
  const { errorHandler } = require('../middleware/errors.js');
  const fixture = express();
  fixture.use(requestContext(logger));
  fixture.get('/api/v1/test-error', () => { throw new Error('PRIVATE_INTERNAL_DETAIL'); });
  fixture.use(errorHandler(logger));
  const server = fixture.listen(0, '127.0.0.1');
  servers.push(server);
  await once(server, 'listening');
  const response = await fetch('http://127.0.0.1:' + server.address().port + '/api/v1/test-error');
  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), {
    error: { code: 'INTERNAL_ERROR', message: 'Internal server error', requestId: response.headers.get('x-request-id') }
  });
  assert.doesNotMatch(JSON.stringify(logs), /PRIVATE_INTERNAL_DETAIL/);
  assert.ok(logs.some(entry => entry.event === 'http_error' && entry.requestId === response.headers.get('x-request-id')));
});

test('Hero WebM: own MIME, byte ranges and immutable content-addressed cache', async () => {
  const html = await readFile(path.join(root, 'public/index.html'), 'utf8');
  for (const [, url] of html.matchAll(/data-src-(?:mobile|desktop)="([^"]+\.webm)"/g)) {
    const head = await fetch(dev + url, { method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.match(head.headers.get('content-type'), /^video\/webm/);
    assert.match(head.headers.get('cache-control'), /immutable/);
    const part = await fetch(dev + url, { headers: { Range: 'bytes=0-31' } });
    assert.equal(part.status, 206);
    assert.match(part.headers.get('content-range'), /^bytes 0-31\//);
    assert.equal((await part.arrayBuffer()).byteLength, 32);
  }
  assert.equal([...html.matchAll(/data-src-(?:mobile|desktop)="([^"]+\.webm)"/g)].length, 2);
});

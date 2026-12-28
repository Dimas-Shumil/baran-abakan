'use strict';

const express = require('express');
const path = require('node:path');
const {readFile}=require('node:fs/promises');
const { methodNotAllowed, notFound } = require('../middleware/errors');

const pages = Object.freeze({
  '/': 'public/index.html',
  '/en/': 'public/en/index.html',
  '/events': 'public/events.html',
  '/en/events': 'public/en/events.html',
  '/promotions': 'public/promotions.html',
  '/news': 'public/news.html',
  '/en/promotions': 'public/en/promotions.html',
  '/en/news': 'public/en/news.html',
  '/privacy': 'public/privacy.html',
  '/en/privacy': 'public/en/privacy.html'
});

// Раздача только согласованных типов ресурсов. Исходные SCSS, HTML-компоненты,
// manifest зависимостей, админ-страницы и корень проекта не публикуются.
const assetTypes = Object.freeze({
  css: ['.css'],
  fonts: ['.woff', '.woff2', '.ttf', '.otf'],
  img: ['.webp', '.png', '.jpg', '.jpeg', '.svg', '.gif', '.avif', '.ico'],
  icons: ['.svg', '.png', '.ico', '.webp'],
  scripts: ['.js', '.mjs'],
  menu: ['.pdf'],
  video: ['.mp4', '.webm'],
  locales: ['.json']
});

function publicRoutes(root, config) {
  const router = express.Router({ caseSensitive: true, strict: true });

  for (const [url, file] of Object.entries(pages)) {
    router.get(url, async (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      if(!config.demoEnabled && (url==='/'||url==='/en/')){
        const html=await readFile(path.join(root,file),'utf8');
        return res.type('html').send(html.replace('data-booking>', 'data-booking data-booking-mode="live">'));
      }
      res.sendFile(file, { root, dotfiles: 'deny' }, err => { if (err) next(err); });
    });
    router.all(url, methodNotAllowed);
  }

  router.get('/en', (req, res) => res.redirect(308, '/en/'));
  router.all('/en', methodNotAllowed);

  for (const [directory, extensions] of Object.entries(assetTypes)) {
    router.use('/site/' + directory, (req, res, next) => {
      if (!['GET', 'HEAD'].includes(req.method)) return methodNotAllowed(req, res);
      const decoded = decodeURIComponent(req.path);
      if (decoded.includes('\\') || decoded.split('/').some(part => part.startsWith('.') || part.replace(/[ .]+$/g, '').toLowerCase() === 'admin') ||
          !extensions.includes(path.extname(decoded).toLowerCase())) {
        return notFound(req, res);
      }
      next();
    }, express.static(path.join(root, 'site', directory), {
      dotfiles: 'deny',
      index: false,
      redirect: false,
      fallthrough: true,
      maxAge: 0,
      setHeaders(res, filename) {
        if (directory === 'video' && /^hero-(?:mobile|desktop)-[a-f0-9]{12}\.webm$/.test(path.basename(filename))) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      }
    }), notFound);
  }

  // Данные прототипа доступны только локально; в production маршрут отсутствует.
  if (config.demoEnabled) {
    router.get('/demo-data/events.json', (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile('demo-data/events.json', { root }, err => { if (err) next(err); });
    });
    router.all('/demo-data/events.json', methodNotAllowed);
  }

  return router;
}

module.exports = { publicRoutes };

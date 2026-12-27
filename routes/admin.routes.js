'use strict';

const express = require('express');
const { notFound, methodNotAllowed } = require('../middleware/errors');
const { adminPages, renderAdminPage, canPreview } = require('../services/admin-preview');

function adminRoutes(root, config) {
  const router = express.Router({ caseSensitive: true, strict: true });
  const allowedAssets = {
    'admin.css': 'site/css/admin/admin.css',
    'main.js': 'site/scripts/admin/main.js',
    'modules/model.js': 'site/scripts/admin/modules/model.js',
    'modules/views.js': 'site/scripts/admin/modules/views.js'
  };
  function guard(req, res, next) {
    if (!canPreview(config, req)) return notFound(req, res);
    if (!['GET', 'HEAD'].includes(req.method)) return methodNotAllowed(req, res);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  }
  for (const [url, page] of Object.entries(adminPages)) {
    router.get(url, guard, async (req, res) => {
      res.type('html').send(await renderAdminPage(root, page));
    });
    router.all(url, guard, methodNotAllowed);
  }
  for (const [name, file] of Object.entries(allowedAssets)) {
    const url = '/' + file;
    router.get(url, guard, (req, res, next) => {
      res.sendFile(file, {root, dotfiles: 'deny'}, err => {if (err) next(err);});
    });
    router.all(url, guard, methodNotAllowed);
  }
  return router;
}
module.exports = { adminRoutes };

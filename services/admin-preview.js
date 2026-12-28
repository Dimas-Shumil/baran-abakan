'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

const titles = Object.freeze({dashboard:'Главная',analytics:'Аналитика',login:'Вход',bookings:'Бронирования',halls:'Карта залов',calendar:'Календарь',events:'Афиша',promotions:'Акции',news:'Новости',media:'Медиатека',users:'Сотрудники',settings:'Настройки',audit:'Журнал действий'});
const adminPages = Object.freeze(Object.fromEntries(Object.keys(titles).map(page => [page === 'dashboard' ? '/admin' : '/admin/'+page,page])));

function canPreview(config, req) {
  if (config.nodeEnv !== 'development' || config.appEnv !== 'development' || config.adminPreview !== true || config.host !== '127.0.0.1') return false;
  const remote = req.socket.remoteAddress;
  if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remote)) return false;
  if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(req.headers.host || '')) return false;
  if (Object.keys(req.headers).some(key => key === 'forwarded' || key.startsWith('x-forwarded-'))) return false;
  if (req.headers['sec-fetch-site'] === 'cross-site') return false;
  return true;
}
async function renderAdminPage(root, page) {
  if (!Object.hasOwn(titles,page)) throw new Error('Unknown admin page');
  const read = file => fs.readFile(path.join(root,file),'utf8');
  const [layout, content, sidebar, header] = await Promise.all([
    read('components/admin/layout.html'),read('admin-pages/'+page+'.html'),
    page==='login'?'':read('components/admin/sidebar.html'),
    page==='login'?'':read('components/admin/header.html')
  ]);
  const values = {TITLE:titles[page],BODY_CLASS:page==='login'?'login-view':'admin-view',PAGE:content,SIDEBAR:sidebar,HEADER:header};
  return layout.replace(/\{\{([A-Z_]+)\}\}/g, (_, key) => values[key] ?? '');
}
module.exports = {adminPages,renderAdminPage,canPreview};

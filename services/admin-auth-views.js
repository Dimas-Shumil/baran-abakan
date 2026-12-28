'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { canAccess } = require('../middleware/admin-auth');
const escape = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const title = Object.freeze({dashboard:'Главная',analytics:'Аналитика',bookings:'Бронирования',halls:'Карта залов',calendar:'Календарь',events:'Афиша',promotions:'Акции',news:'Новости',media:'Медиатека',users:'Сотрудники',settings:'Настройки',audit:'Журнал действий'});
const labels = Object.freeze({OWNER:'Владелец',MANAGER:'Менеджер',ADMIN:'Администратор'});
const link = (page,text,icon)=>'<a href="'+(page==='dashboard'?'/admin':'/admin/'+page)+'" data-nav="'+page+'"><span class="nav-icon" aria-hidden="true">'+icon+'</span>'+text+'</a>';
const groups = [
  ['Основное',[['dashboard','Главная','▦'],['analytics','Аналитика','▥']]],
  ['Бронирования',[['bookings','Бронирования','≡'],['halls','Карта залов','▧'],['calendar','Календарь','▤']]],
  ['Контент',[['events','Афиша','◷'],['promotions','Акции','%'],['news','Новости','▱'],['media','Медиатека','▣']]],
  ['Управление',[['users','Сотрудники','♙'],['settings','Настройки','⚙'],['audit','Журнал действий','◴']]]
];
const template = (root,name)=>fs.readFile(path.join(root,'admin-pages',name),'utf8');
function substitute(html, values) { return html.replace(/\{\{([A-Z_]+)\}\}/g,(_,key)=>values[key]??''); }
function loginView(root,csrf,error='') {
  return template(root,'auth-login.html').then(html=>substitute(html,{CSRF:escape(csrf),ERROR:error?'<p class="notice" role="alert">'+escape(error)+'</p>':''}));
}
function shellView(root,page,user,csrf) {
  const nav = groups.map(([label,links])=>{
    const visible = links.filter(([id])=>canAccess(user.role,id));
    return visible.length?'<div class="nav-group"><p>'+label+'</p>'+visible.map(args=>link(...args)).join('')+'</div>':'';
  }).join('').replace('data-nav="'+page+'"','data-nav="'+page+'" aria-current="page"');
  return template(root,'auth-shell.html').then(html=>substitute(html,{TITLE:escape(title[page]),PAGE:escape(page),NAV:nav,NAME:escape(user.displayName),ROLE:escape(labels[user.role]),INITIAL:escape([...user.displayName.trim()][0]||'—'),CSRF:escape(csrf),
    CONTENT:page==='analytics'?'<section data-analytics aria-label="Аналитика ресторана"><p role="status">Загрузка аналитики…</p></section>':page==='bookings'?'<section class="panel" data-booking-management><p role="status">Загрузка бронирований…</p></section>':['settings','halls'].includes(page)?'<section class="panel" data-booking-admin="'+page+'"><p role="status">Загрузка настроек бронирования…</p></section>':['events','promotions','news'].includes(page)?'<section class="panel" data-publications aria-label="Управление публикациями"><p role="status">Загрузка публикаций…</p></section>':page==='dashboard'?'<section class="panel"><h2>Рабочее пространство</h2><p>Вход выполнен. Доступны разделы согласно вашей роли.</p><p class="muted">Рабочие данные и операции будут подключены на следующих этапах.</p></section>':'<section class="panel"><h2>'+escape(title[page])+'</h2><p>Подключение рабочих данных предусмотрено на следующем этапе разработки.</p></section>'}));
}
const csrfErrorView = root => template(root,'auth-csrf-error.html');
const loginStatusView = (root,message)=>template(root,'auth-status.html').then(html=>substitute(html,{MESSAGE:escape(message)}));
module.exports = { loginView, shellView, csrfErrorView, loginStatusView };

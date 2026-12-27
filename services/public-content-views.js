'use strict';

const { images } = require('./publications');
const allowedImages = new Set(images.map(image => image.path));
const escape = value => String(value ?? '').replace(/[&<>"']/g,char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const prefix = locale => locale === 'EN' ? '/en' : '';
const categories = {EVENT:'events',PROMOTION:'promotions',NEWS:'news'};
const labels = {
  RU:{all:'Все',EVENT:'Афиша',PROMOTION:'Акции',NEWS:'Новости',title:'Афиша, акции и новости',empty:'Пока нет актуальных публикаций.',error:'Публикации временно недоступны.',home:'На главную',back:'К каталогу',previous:'Назад',next:'Далее',language:'English'},
  EN:{all:'All',EVENT:'Events',PROMOTION:'Offers',NEWS:'News',title:'Events, offers and news',empty:'No current publications yet.',error:'Publications are temporarily unavailable.',home:'Home',back:'Back to catalog',previous:'Previous',next:'Next',language:'Русский'}
};
function catalogUrl(locale,type,page=1){
  const base=prefix(locale)+(type==='PROMOTION'?'/promotions':type==='NEWS'?'/news':'/events');
  const query=new URLSearchParams();
  if(type==='EVENT')query.set('type','events');
  if(page>1)query.set('page',String(page));
  return base+(query.size?'?'+query:'');
}
function detailUrl(record){
  return prefix(record.locale)+'/'+categories[record.type]+'/'+encodeURIComponent(record.slug);
}
function dateMarkup(record){
  const value=record.type==='EVENT'?record.eventStartsAt:record.publishedAt;
  const date=new Date(value);
  if(!value||!Number.isFinite(date.getTime()))return '';
  const locale=record.locale==='EN'?'en-GB':'ru-RU';
  const options={day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Krasnoyarsk'};
  if(record.type==='EVENT')Object.assign(options,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  return '<time class="event-card__date" datetime="'+escape(date.toISOString())+'">'+escape(new Intl.DateTimeFormat(locale,options).format(date))+'</time>';
}
function imageMarkup(record){
  // Не подставляем произвольный URL. Для публикации без фото используем согласованный снимок интерьера.
  const path=allowedImages.has(record.imagePath)?record.imagePath:'/site/img/restaurant-about.webp';
  return '<div class="event-card__visual"><img src="'+escape(path)+'" alt="" loading="lazy" decoding="async"></div>';
}
function card(record){
  const desc=Array.from(record.description);
  const excerpt=desc.length>220?desc.slice(0,217).join('').trimEnd()+'…':record.description;
  return '<article class="event-card"><a class="event-card__link" href="'+escape(detailUrl(record))+'">'+imageMarkup(record)+
    '<div class="event-card__copy"><span class="event-card__category">'+escape(labels[record.locale][record.type])+'</span>'+dateMarkup(record)+
    '<h3 class="event-card__title">'+escape(record.title)+'</h3><p class="event-card__description">'+escape(excerpt)+'</p></div></a></article>';
}
function renderGrid(html,records,locale,unavailable=false){
  const markup=records.map(card).join('\n');
  return html.replace(/(<div\b[^>]*\bdata-events-grid\b[^>]*>)\s*<\/div>/,(_,opening)=>opening+markup+'</div>')
    .replace(/<p\b[^>]*\bdata-events-empty\b[^>]*>[\s\S]*?<\/p>/,()=>'<p class="events__empty" data-events-empty'+(records.length?' hidden':'')+'>'+escape(unavailable?labels[locale].error:labels[locale].empty)+'</p>');
}
function renderCatalog(html,{data,meta},locale,type,unavailable=false){
  const t=labels[locale],title=type?t[type]:t.title;
  const nav=[undefined,'EVENT','PROMOTION','NEWS'].map(category=>'<a href="'+escape(catalogUrl(locale,category))+'"'+(category===type?' aria-current="page"':'')+'>'+escape(category?t[category]:t.all)+'</a>').join('');
  const other=locale==='EN'?'RU':'EN';
  const lang='<a class="events__language" href="'+escape(catalogUrl(other,type,meta.page))+'" lang="'+other.toLowerCase()+'">'+t.language+'</a>';
  const last=Math.max(1,Math.ceil(meta.total/meta.limit)),links=[];
  if(meta.page>1)links.push('<a href="'+escape(catalogUrl(locale,type,meta.page-1))+'">'+t.previous+'</a>');
  if(meta.page<last)links.push('<a href="'+escape(catalogUrl(locale,type,meta.page+1))+'">'+t.next+'</a>');
  const pagination=links.length?'<nav class="events__pagination" aria-label="'+(locale==='RU'?'Страницы каталога':'Catalog pages')+'">'+links.join('')+'</nav>':'';
  return renderGrid(html,data,locale,unavailable)
    .replace(/<title>[^<]*<\/title>/,()=>'<title>'+escape(title)+' — Baran &amp; Biser</title>')
    .replace(/<meta name="description"[^>]*>/,()=>'<meta name="description" content="'+escape(title)+' — Baran &amp; Biser">')
    .replace(/(<h1 class="events__title">)[^<]*(<\/h1>)/,(_,a,b)=>a+escape(title)+b)
    .replace(/(<nav class="events__filters"[^>]*>)[\s\S]*?<\/nav>/,(_,a)=>a+nav+lang+'</nav>')
    .replace('<!-- publications-pagination -->',()=>pagination);
}
function detail(record,alternate){
  const t=labels[record.locale], desc=Array.from(record.description).slice(0,160).join('');
  const lang=record.locale.toLowerCase();
  const other=record.locale==='EN'?'RU':'EN';
  return '<!doctype html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<meta name="robots" content="noindex,nofollow"><title>'+escape(record.title)+' — Baran &amp; Biser</title><meta name="description" content="'+escape(desc)+'">'+
    '<link rel="canonical" href="'+escape(detailUrl(record))+'"><link rel="stylesheet" href="/site/css/main.min.css"></head><body>'+
    '<main class="events events__archive"><div class="events__inner"><nav class="events__filters"><a href="'+escape(catalogUrl(record.locale,record.type))+'">'+t.back+'</a>'+
    '<a href="'+prefix(record.locale)+'/#events">'+t.home+'</a><a class="events__language" lang="'+other.toLowerCase()+'" href="'+escape(alternate?detailUrl(alternate):catalogUrl(other,record.type))+'">'+t.language+'</a></nav>'+
    '<article class="publication-detail"><span class="event-card__category">'+t[record.type]+'</span><h1 class="events__title">'+escape(record.title)+'</h1>'+dateMarkup(record)+
    imageMarkup(record)+'<p class="event-card__description">'+escape(record.description)+'</p></article></div></main></body></html>';
}
module.exports={renderGrid,renderCatalog,detail,detailUrl,catalogUrl};

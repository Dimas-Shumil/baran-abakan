import {makeDemo,today,tables,zoneNames,statuses,publicationStatuses,occupancyNames,available,confirmBooking,cancelBooking,releaseTable,intervals,overlap,minute,time} from './modules/model.js';
import * as v from './modules/views.js';

const pageInfo={dashboard:['Главная','Сводка работы ресторана'],analytics:['Аналитика','Статистика бронирований и посещений'],bookings:['Бронирования','Заявки и ручное резервирование'],halls:['Карта залов','Доступность столиков на выбранный интервал'],calendar:['Календарь','Интервалы занятости по столикам'],events:['Афиша','Управление мероприятиями'],promotions:['Акции','Управление акциями'],news:['Новости','Управление новостями'],media:['Медиатека','Материалы публикаций'],users:['Сотрудники','Учётные записи ресторана'],settings:['Настройки','Параметры работы ресторана'],audit:['Журнал действий','История административных действий']};
const state=makeDemo();
const filter={date:today(),status:'ALL',search:'',zone:'all',time:'18:00'};
const pageRoot=document.querySelector('[data-page]');
let page=pageRoot?.dataset.page;
const dialog=document.querySelector('#admin-dialog');
let dialogFocus=null,toastTimer;
const content=document.querySelector('#page-content');
const actions=document.querySelector('#page-actions');
const publicationPages=['events','promotions','news'];
const route=p=>p==='dashboard'?'/admin':'/admin/'+p;
const readForm=f=>Object.fromEntries(new FormData(f));
const uid=prefix=>prefix+crypto.randomUUID();
function notify(message){const modal=dialog?.open&&dialog.querySelector('.dialog-message');if(modal){modal.textContent=message;modal.hidden=false;return;}const el=document.querySelector('.toast');if(!el)return;el.textContent=message;el.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('visible'),3500);}
function log(action){state.audit.push({action,actor:'Владелец',at:new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Krasnoyarsk',dateStyle:'short',timeStyle:'short'}).format(new Date())});}
function updateCount(){const count=document.querySelector('#new-count');if(count)count.textContent=state.bookings.filter(b=>b.status==='NEW').length;}
function render(){
 if(!content||!Object.hasOwn(pageInfo,page))return;
 pageRoot.dataset.page=page;
 document.title=pageInfo[page][0]+' · Баран и бисер';
 document.querySelector('#page-title').textContent=pageInfo[page][0];
 document.querySelector('.page-heading p').textContent=pageInfo[page][1];
 document.querySelectorAll('[data-nav]').forEach(a=>{if(a.dataset.nav===page)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
 actions.innerHTML=['dashboard','bookings'].includes(page)?v.button('Новая бронь','new-booking','',true):publicationPages.includes(page)?v.button('Создать публикацию','new-publication','',true):'';
 content.innerHTML=page==='analytics'?'<section class="panel"><p>Для аналитики войдите в защищённую панель с подключённой базой данных.</p></section>':publicationPages.includes(page)?v.publications(state,page):page==='dashboard'?v.dashboard(state,today()):page==='bookings'?v.bookings(state,filter):['halls','calendar'].includes(page)?v[page](state,filter):v[page](state);
 updateCount();
}
function navigate(next,push=true){if(!Object.hasOwn(pageInfo,next))return;page=next;if(['halls','calendar'].includes(page)&&!filter.date)filter.date=today();if(push)history.pushState({page},'',route(page));closeMenu();render();document.querySelector('#main').focus();window.scrollTo(0,0);}
function openDialog(title,body){if(!dialog.open)dialogFocus=document.activeElement;dialog.querySelector('.dialog-body').innerHTML='<div class="dialog-heading"><h2 id="dialog-title">'+v.esc(title)+'</h2>'+v.button('Закрыть','close-dialog')+ '</div><p class="dialog-message notice" role="alert" hidden></p>'+body; if(!dialog.open)dialog.showModal();}
function closeDialog(){if(dialog.open)dialog.close();}
dialog?.addEventListener('close',()=>{if(dialogFocus?.isConnected)dialogFocus.focus();else document.querySelector('#main')?.focus();});
function finish(message){log(message);closeDialog();render();notify(message+' · без записи в БД');}
const tableOptions=items=>items.map(t=>[t.id,'Стол № '+t.id+' · '+t.capacity+' мест']);
function bookingDetails(id){
 const b=state.bookings.find(x=>x.id===id);if(!b)return;
 const candidates=available(state,b.date,b.start,b.end,b.guests,b.id);
 const description='<dl class="details"><dt>Гость</dt><dd>'+v.esc(b.name)+'</dd><dt>Телефон</dt><dd>'+v.esc(b.phone)+'</dd><dt>Дата и время</dt><dd>'+v.esc(b.date)+' · '+time(b.start)+' – '+time(b.end)+'</dd><dt>Гостей</dt><dd>'+b.guests+'</dd><dt>Выбор гостя</dt><dd>'+(b.requested?'Стол № '+b.requested:'Любой свободный стол')+'</dd><dt>Назначенный стол</dt><dd>'+(b.table?'№ '+b.table:'Не назначен')+'</dd><dt>Статус</dt><dd>'+v.badge(b.status,statuses[b.status])+'</dd>'+(b.status==='NEW'?'<dt>Ожидание подтверждения</dt><dd>'+v.esc(b.waitMinutes??state.settings.wait)+' мин</dd>':'')+'<dt>Источник</dt><dd>'+(b.source==='MANUAL'?'Ручная бронь':'Онлайн-заявка')+'</dd></dl>';
 const confirmation=b.status==='NEW'?'<form data-form="confirm" data-id="'+v.esc(id)+'">'+v.select('Назначить стол','table',[['','Выберите стол'],...tableOptions(candidates)],b.requested??'')+'<button type="submit" class="btn primary" '+(!candidates.length?'disabled':'')+'>Подтвердить</button></form>':'';
 openDialog('Заявка '+id,description+confirmation+'<div class="dialog-actions">'+(b.status!=='CANCELLED'?v.button('Отменить','cancel-booking',id):'')+(b.status==='CONFIRMED'&&!b.released?v.button('Освободить столик','release',id):'')+'</div>'+(b.released?'<p class="notice">Столик освобождён. Статус заявки сохранён.</p>':''));
}
function newBooking(id=''){
 openDialog('Новая ручная бронь','<p class="notice">Используйте только вымышленные контакты.</p><form data-form="new-booking" class="stack-form">'+v.input('Имя гостя','name','','text','required maxlength="100"')+v.input('Телефон','phone','','tel','required maxlength="32"')+'<div class="form-grid">'+v.input('Дата','date',filter.date||today(),'date','required')+v.input('Начало','start',filter.time,'time','required')+v.input('Окончание','end',time(minute(filter.time)+90).slice(0,5),'time','required')+v.input('Гостей','guests',2,'number','min="1" max="12" required')+'</div>'+v.select('Стол','table',[['','Любой свободный стол'],...tableOptions([...tables].sort((a,b)=>a.id-b.id))],id)+'<p class="muted">Если выбран любой стол, подходящий столик назначается при сохранении ручной брони.</p><button class="btn primary" type="submit">Создать бронь</button></form>');
}
function tableDetails(id){
 const t=tables.find(x=>x.id===Number(id));if(!t)return;
 const current=intervals(state,t.id,filter.date);
 openDialog('Стол № '+id,'<p>'+zoneNames[t.zone]+' · '+t.capacity+' мест · '+filter.date+'</p>'+v.table(['Интервал','Состояние','Действие'],current.map(b=>[time(b.start)+' – '+time(b.end),v.badge(b.type,occupancyNames[b.type]),b.id.startsWith('B')?v.button('Открыть заявку','booking',b.id):v.button('Освободить','release',b.id)]))+'<div class="dialog-actions">'+v.button('Создать бронь','new-booking',id,true)+v.button('Отметить занятость','new-block',id)+v.button('Заблокировать','new-block',id+'-blocked')+'</div>');
}
function newBlock(id){
 const [table,blocked]=id.split('-');
 openDialog(blocked?'Блокировка стола':'Отметка занятости','<form data-form="block" data-id="'+table+'" data-type="'+(blocked?'blocked':'occupied')+'">'+v.input('Дата','date',filter.date,'date','required')+v.input('С','start',filter.time,'time','required')+v.input('До','end',time(minute(filter.time)+90).slice(0,5),'time','required')+'<button class="btn primary" type="submit">Сохранить</button></form>');
}
function publication(id){
 const p=state.publications.find(x=>x.id===id)||{kind:page,title:'',en:'',description:'',descriptionEn:'',date:today(),until:'',eventDate:'',image:'',status:'DRAFT'};
 openDialog(id?'Редактирование публикации':'Новая публикация','<form data-form="publication" data-id="'+v.esc(id)+'" data-kind="'+p.kind+'">'+v.input('Заголовок RU','title',p.title,'text','required maxlength="150"')+v.input('Заголовок EN','en',p.en,'text','required maxlength="150"')+'<label>Описание RU<textarea name="description" required>'+v.esc(p.description)+'</textarea></label><label>Описание EN<textarea name="descriptionEn" required>'+v.esc(p.descriptionEn)+'</textarea></label>'+v.select('Изображение','image',[['','Без изображения'],...state.media.map(m=>[m.url,m.name])],p.image)+'<div class="form-grid">'+v.input('Дата публикации','date',p.date,'date','required')+v.input('Актуально до','until',p.until,'date')+'</div>'+(p.kind==='events'?v.input('Начало мероприятия','eventDate',p.eventDate,'datetime-local','required'):'')+v.select('Статус','status',Object.entries(publicationStatuses),p.status)+'<button type="submit" class="btn primary">Сохранить</button></form>');
}
const mobile=matchMedia('(max-width: 1024px)');
function syncSidebar(){const sidebar=document.querySelector('.sidebar');if(sidebar)sidebar.inert=mobile.matches&&!document.body.classList.contains('menu-open');}
function closeMenu(){document.body.classList.remove('menu-open');document.querySelector('.menu-toggle')?.setAttribute('aria-expanded','false');const s=document.querySelector('.scrim');if(s)s.hidden=true;syncSidebar();}
function toggleMenu(){if(document.body.classList.contains('menu-open'))return closeMenu();document.body.classList.add('menu-open');document.querySelector('.menu-toggle')?.setAttribute('aria-expanded','true');document.querySelector('.scrim').hidden=false;syncSidebar();document.querySelector('.sidebar a')?.focus();}
document.addEventListener('click',e=>{
 const nav=e.target.closest('a[data-nav], .brand, .notification');
 if(nav&&content&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!e.altKey&&e.button===0){e.preventDefault();if(nav.classList.contains('notification'))Object.assign(filter,{date:'',status:'NEW',search:''});navigate(nav.dataset.nav|| (nav.classList.contains('notification')?'bookings':'dashboard'));return;}
 if(e.target.closest('.menu-toggle'))return toggleMenu();
 if(e.target.closest('.scrim'))return closeMenu();
 const el=e.target.closest('[data-action]');if(!el)return;
 const {action,id}=el.dataset;
 switch(action){
 case 'close-dialog':closeDialog();break;
 case 'booking':bookingDetails(id);break;
 case 'new-booking':newBooking(id);break;
 case 'cancel-booking':if(cancelBooking(state,id))finish('Заявка отменена');break;
 case 'release':if(releaseTable(state,id))finish('Столик освобождён');break;
 case 'table':tableDetails(id);break;
 case 'new-block':newBlock(id);break;
 case 'publication':publication(id);break;
 case 'new-publication':publication('');break;
 case 'today':filter.date=today();render();break;
 case 'reset-filter':Object.assign(filter,{date:'',status:'ALL',search:''});render();break;
 case 'exception':openDialog('Исключение графика','<form data-form="exception">'+v.input('Дата','date',today(),'date','required')+v.select('Режим','closed',[['false','Изменённый график'],['true','Закрыто']],'false')+v.input('Открытие','open','11:00','time')+v.input('Закрытие','close','01:00','time')+'<button class="btn primary" type="submit">Добавить</button></form>');break;
 case 'remove-exception':state.settings.exceptions.splice(Number(id),1);finish('Исключение удалено');break;
 }
});
document.addEventListener('change',e=>{if(e.target.closest('.toolbar')&&Object.hasOwn(filter,e.target.name)){filter[e.target.name]=e.target.value;render();}});
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.matches('.toolbar input[type=search]')){filter.search=e.target.value;render();}if(e.key==='Escape'&&document.body.classList.contains('menu-open')){closeMenu();document.querySelector('.menu-toggle')?.focus();}});
window.addEventListener('popstate',()=>{const p=Object.keys(pageInfo).find(k=>route(k)===location.pathname);if(p)navigate(p,false);});
document.addEventListener('submit',e=>{
 e.preventDefault();const f=e.target,d=readForm(f),{form,id,kind,type}=f.dataset;
 if(f.id==='settings-form'){
  const numbers=['visit','wait','cleanup','horizon'];for(const k of numbers){if(!Number.isSafeInteger(Number(d[k])))return notify('Проверьте параметры');}
  for(const k of ['name','phone','address','menuUrl'])state.settings[k]=d[k];for(const k of numbers)state.settings[k]=Number(d[k]);state.settings.hours=state.settings.hours.map((_,i)=>({open:d['open'+i],close:d['close'+i]}));return finish('Настройки обновлены');
 }
 if(form==='confirm'){if(!confirmBooking(state,id,Number(d.table)))return notify('Выберите свободный подходящий стол');return finish('Заявка подтверждена');}
 if(form==='new-booking'||form==='block'){
  const start=minute(d.start);let end=minute(d.end);if(end<start)end+=1440;
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start||!d.date)return notify('Проверьте интервал');
  if(form==='new-booking'){
   const choices=available(state,d.date,start,end,Number(d.guests));const t=d.table?choices.find(t=>t.id===Number(d.table)):choices[0];
   if(!t)return notify('Нет подходящего свободного столика');
   if(d.name.trim().length<2||d.phone.replace(/\D/g,'').length<7)return notify('Проверьте введённые контакты');
   state.bookings.push({id:uid('B'),name:d.name.trim(),phone:d.phone,guests:Number(d.guests),requested:d.table?Number(d.table):null,table:t.id,start,end,date:d.date,status:'CONFIRMED',source:'MANUAL',released:false});return finish('Ручная бронь создана');
  }
  if(overlap(state,Number(id),d.date,start,end+(type==='occupied'?state.settings.cleanup:0)))return notify('Интервал пересекается с занятостью');
  state.blocks.push({id:uid('O'),table:Number(id),date:d.date,start,end,type});return finish(type==='blocked'?'Столик заблокирован':'Занятость отмечена');
 }
 if(form==='publication'){if(d.until&&d.until<d.date)return notify('Проверьте срок актуальности');if(!state.media.some(m=>m.url===d.image)&&d.image)return notify('Выберите материал');const p={...d,id:id||uid('P'),kind};const i=state.publications.findIndex(x=>x.id===id);if(i<0)state.publications.push(p);else state.publications[i]=p;return finish('Публикация обновлена');}
 if(form==='exception'){if(state.settings.exceptions.some(x=>x.date===d.date))return notify('Дата уже добавлена');state.settings.exceptions.push({...d,closed:d.closed==='true'});return finish('Исключение добавлено');}
});
if(content){syncSidebar();mobile.addEventListener('change',closeMenu);render();const updateClock=()=>{document.querySelector('.local-clock').textContent=new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Krasnoyarsk',hour:'2-digit',minute:'2-digit'}).format(new Date())+' · Абакан';};updateClock();setInterval(updateClock,30000);}

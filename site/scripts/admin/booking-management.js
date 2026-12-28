const base='/api/v1/admin',MIN=60000,offset=420*MIN;
const local=d=>new Date(new Date(d).getTime()+offset).toISOString().slice(0,16);
const pretty=d=>d?local(d).replace('T',' '):'—';
const statuses={NEW:'Новая',CONFIRMED:'Подтверждена',CANCELLED:'Отменена'};
function el(tag,text,attrs={}){
  const n=document.createElement(tag);if(text!=null)n.textContent=text;
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
  return n;
}
const button=(text,action,primary=false)=>{
  const b=el('button',text,{type:'button',class:'btn'+(primary?' primary':'')});b.addEventListener('click',action);return b;
};
const field=(label,node)=>{const wrap=el('label',null,{class:'booking-config-field'});wrap.append(el('span',label),node);return wrap;};
const input=(type,value='',attrs={})=>el('input',null,{type,value,...attrs});
const select=values=>{const s=el('select');for(const [v,t] of values)s.append(new Option(t,v));return s;};
const tableName=t=>t?t.hall.name+' · Стол № '+t.number:'Мне всё равно';
export function initBookingManagement(main,signal){
  const root=main.querySelector('[data-booking-management]');if(!root)return;
  let page=1,serverOffset=0,request=0,loading=false,refreshPending=false,scope='active',settings={bookingSlotMinutes:15,visitDurationMinutes:90};
  const notice=el('p',null,{role:'status',class:'muted'}),date=input('date'),status=select([['ALL','Все статусы'],...Object.entries(statuses)]),search=input('search','',{maxlength:'100',placeholder:'Имя, телефон, столик'});
  const list=el('div'),blocks=el('div'),counter=el('strong'),nav=el('div',null,{class:'booking-management-actions'}),formArea=el('div',null,{class:'booking-management-form'});
  const toolbar=el('div',null,{class:'booking-config-grid'});
  const archiveToggle=button('Архив',()=>{scope=scope==='active'?'archive':'active';page=1;closeForm();refresh();});
  archiveToggle.hidden=true;
  const formNotice=el('p',null,{role:'alert',class:'muted'});
  async function api(path,body){
    const res=await fetch(base+path,{signal,cache:'no-store',...(body!==undefined?{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':document.querySelector('input[name=csrf]').value},body:JSON.stringify(body)}:{})});
    if(res.status===401){location.assign('/admin/login');throw new Error('Войдите снова.');}
    const data=await res.json();if(!res.ok)throw new Error(data.error?.message||'Запрос не выполнен.');return data.data;
  }
  function showError(e){if(!signal.aborted)notice.textContent=e.message;}
  function closeForm(){formArea.replaceChildren();formNotice.textContent='';}
  function formStart(title){closeForm();const form=el('form');form.append(el('h2',title));formArea.append(form,formNotice,button('Закрыть',closeForm));return form;}
  function submit(form,label,fn){
    const b=el('button',label,{type:'submit',class:'btn primary'});form.append(b);
    form.addEventListener('submit',async e=>{e.preventDefault();if(b.disabled)return;b.disabled=true;formNotice.textContent='Сохранение…';try{await fn();closeForm();await refresh();}catch(e){if(!signal.aborted)formNotice.textContent=e.message;}finally{b.disabled=false;}});
  }
  async function action(path,b){
    if(b.disabled)return;b.disabled=true;
    try{await api(path,{});await refresh();}catch(e){showError(e);await refresh(true);}finally{b.disabled=false;}
  }
  function fillTables(target,tables){target.replaceChildren(new Option(tables.length?'Выберите столик':'Нет доступных столиков',''));for(const t of tables)target.append(new Option(tableName(t)+' · '+t.capacity+' мест',t.id));}
  function confirmation(b){
    const originalMinutes=(new Date(b.endsAt)-new Date(b.startsAt))/MIN;
    const form=formStart('Подтверждение заявки'),minutes=input('number',String(originalMinutes),{min:'1',max:'720',required:''}),table=select([['','Проверяем доступность…']]),msg=el('p',null,{role:'status'});
    table.required=true;let serial=0;
    async function check(){const token=++serial;table.disabled=true;try{const rows=await api('/bookings/'+b.id+'/available-tables'+(Number(minutes.value)===originalMinutes?'':'?minutes='+encodeURIComponent(minutes.value)));if(token!==serial)return;fillTables(table,rows);if(b.requestedTable&&rows.some(t=>t.id===b.requestedTable.id))table.value=b.requestedTable.id;msg.textContent='';}catch(e){if(token===serial){fillTables(table,[]);msg.textContent=e.message;}}finally{if(token===serial)table.disabled=false;}}
    form.append(el('p',b.guestName+' · '+pretty(b.startsAt)),field('Длительность визита, мин.',minutes),field('Столик',table),msg);
    minutes.addEventListener('change',check);check();
    submit(form,'Подтвердить',()=>{if(table.disabled||!table.value)throw new Error('Выберите доступный столик.');return api('/bookings/'+b.id+'/confirm',{tableId:table.value,...(Number(minutes.value)===originalMinutes?{}:{minutes:Number(minutes.value)})});});
  }
  function arrival(b){
    const form=formStart('Посадка гостей'),guests=input('number',String(b.guestCount),{min:'1',max:String(b.assignedTable.capacity),required:''});
    form.append(el('p',b.guestName+' · '+tableName(b.assignedTable)),field('Фактически пришло гостей',guests));
    submit(form,'Отметить прибытие',()=>api('/bookings/'+b.id+'/arrival',{guests:Number(guests.value)}));
  }
  function manual(type){
    const step=settings.bookingSlotMinutes*MIN;
    const form=formStart({RESERVATION:'Новая ручная бронь',OCCUPIED:'Отметить занятость',BLOCKED:'Блокировка столика'}[type]),now=new Date(Date.now()+serverOffset),start=input('datetime-local',local(new Date(Math.ceil((now.getTime()+MIN)/step)*step)),{required:''}),end=input('datetime-local',local(new Date((type==='OCCUPIED'?now.getTime():Math.ceil((now.getTime()+MIN)/step)*step)+settings.visitDurationMinutes*MIN)),{required:''}),guests=input('number','2',{min:'1',max:'99',required:''}),name=input('text','',{maxlength:'100',required:''}),phone=input('tel','',{maxlength:'32',required:''}),table=select([['','Проверьте доступность','']]),msg=el('p',null,{role:'status'});
    table.required=true;const grid=el('div',null,{class:'booking-config-grid'});
    if(type==='RESERVATION')grid.append(field('Имя гостя',name),field('Телефон',phone));
    if(type!=='OCCUPIED')grid.append(field('С',start));else grid.append(el('p','Начало — текущее серверное время.'));
    grid.append(field('До',end));if(type!=='BLOCKED')grid.append(field('Гостей',guests));grid.append(field('Зал и столик',table));
    let serial=0,key=crypto.randomUUID();
    const payload=()=>({...(type==='OCCUPIED'?{}:{startsAt:start.value}),endsAt:end.value,...(type==='BLOCKED'?{}:{guests:Number(guests.value)})});
    async function check(){
      const token=++serial;table.disabled=true;
      try{const rows=await api('/booking/available-tables?'+new URLSearchParams({...payload(),type}));if(token!==serial)return;fillTables(table,rows);msg.textContent='';}catch(e){if(token===serial){fillTables(table,[]);msg.textContent=e.message;}}finally{if(token===serial)table.disabled=false;}
    }
    start.addEventListener('change',()=>{if(start.value)end.value=local(new Date(new Date(start.value+':00+07:00').getTime()+settings.visitDurationMinutes*MIN));});
    for(const n of [start,end,guests])n.addEventListener('change',()=>{key=crypto.randomUUID();check();});
    form.append(grid,button('Проверить доступность',check),msg);check();
    submit(form,'Сохранить',()=>{if(table.disabled||!table.value)throw new Error('Выберите доступный столик.');const data={...payload(),tableId:table.value};return type==='RESERVATION'?api('/bookings',{...data,name:name.value,phone:phone.value,key}):api('/booking/occupancies',{...data,type});});
  }
  function tick(){
    const now=Date.now()+serverOffset;
    list.querySelectorAll('[data-expires]').forEach(n=>{const left=Math.max(0,Math.ceil((Number(n.dataset.expires)-now)/1000));n.textContent='Осталось '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0');});
  }
  function render(data,occupancies){
    workingTools.forEach(b=>b.hidden=data.scope==='archive');
    settings=data.settings;archiveToggle.hidden=!data.canArchive;archiveToggle.textContent=data.scope==='archive'?'К рабочему списку':'Архив';archiveToggle.setAttribute('aria-pressed',String(data.scope==='archive'));counter.textContent=data.scope==='archive'?'Архив бронирований':'Новых заявок: '+data.newCount;serverOffset=new Date(data.now).getTime()-Date.now();
    const rows=data.items.map(b=>{
      const row=el('article',null,{class:'booking-management-row'}),info=el('div'),actions=el('div',null,{class:'booking-management-actions'}),state=el('span',statuses[b.status],{class:'booking-management-status','data-status':b.status});
      info.append(el('strong',b.guestName),el('p',b.guestPhone+' · '+b.guestCount+' гостей'),el('p',pretty(b.startsAt)+' — '+pretty(b.endsAt)),el('p',tableName(b.assignedTable||b.requestedTable)+(b.source==='MANUAL'?' · Ручная бронь':'')),state);
      const now=Date.now()+serverOffset;
      if(b.archivedAt){info.append(el('p','В архиве с '+pretty(b.archivedAt)));row.append(info);return row;}
      if(b.status==='NEW'){
        info.append(el('p',null,{'data-expires':String(new Date(b.expiresAt).getTime())}));
        const confirmButton=button('Подтвердить',()=>confirmation(b),true);confirmButton.disabled=new Date(b.expiresAt)<=now;actions.append(confirmButton);
      }
      if(b.status==='NEW'||b.status==='CONFIRMED'&&new Date(b.startsAt)>now){
        const cancel=button('Отменить',()=>{if(window.confirm('Отменить заявку?'))action('/bookings/'+b.id+'/cancel',cancel);});actions.append(cancel);
      }
      const o=b.occupancies.find(o=>o.type==='RESERVATION'&&!o.cancelledAt);
      if(b.status==='CONFIRMED'&&o){
        if(o.arrivedAt)info.append(el('p','Пришли: '+o.actualGuestCount+' гостей · '+pretty(o.arrivedAt)));
        else if(!o.releasedAt&&new Date(o.startsAt)<=now&&new Date(o.endsAt)>now&&b.assignedTable)actions.append(button('Гости пришли',()=>arrival(b),true));
        if(o.releasedAt)info.append(el('p','Освобождён '+pretty(o.releasedAt)+' · уборка до '+pretty(o.blockedUntil)));
        else if(new Date(o.startsAt)<now&&new Date(o.endsAt)>now){const release=button('Освободить столик',()=>{if(window.confirm('Гости ушли?'))action('/bookings/'+b.id+'/release',release);});actions.append(release);}
      }
      const current=b.occupancies.some(x=>!x.cancelledAt&&!x.releasedAt&&new Date(x.endsAt)>now);
      const completed=b.status==='CONFIRMED'&&!current&&(new Date(b.endsAt)<=now||b.occupancies.some(x=>x.type==='RESERVATION'&&x.releasedAt));
      if(data.canArchive&&!current&&(b.status==='CANCELLED'||completed)){
        const remove=button('Удалить из списка',()=>{if(window.confirm('Перенести бронирование в архив? История и аналитика сохранятся.'))action('/bookings/'+b.id+'/archive',remove);});
        actions.append(remove);
      }
      row.append(info,actions);return row;
    });
    list.replaceChildren(...(rows.length?rows:[el('p','Заявок нет.')]));
    nav.replaceChildren(button('Назад',()=>{if(page>1){page--;refresh();}}),el('span','Страница '+page+' · '+data.total+' заявок'),button('Далее',()=>{if(page*50<data.total){page++;refresh();}}));
    blocks.hidden=data.scope==='archive';blocks.replaceChildren(el('h2','Ручная занятость и блокировки'));
    for(const o of occupancies.items){
      const row=el('article',null,{class:'booking-management-row'}),info=el('div');
      info.append(el('strong',tableName(o.table)),el('p',(o.type==='BLOCKED'?'Блокировка':'Занятость')+' · '+pretty(o.startsAt)+' — '+pretty(o.endsAt)));
      if(o.releasedAt)info.append(el('p','Уборка до '+pretty(o.blockedUntil)));
      row.append(info);
      if(!o.releasedAt&&(o.type==='BLOCKED'||new Date(o.startsAt)<Date.now()+serverOffset&&new Date(o.endsAt)>Date.now()+serverOffset)){const release=button(o.type==='BLOCKED'?'Снять блокировку':'Освободить столик',()=>action('/booking/occupancies/'+o.id+'/release',release));row.append(release);}
      blocks.append(row);
    }
    if(!occupancies.items.length)blocks.append(el('p','Активных интервалов нет.'));tick();
  }
  async function refresh(keepError=false){
    if(signal.aborted)return;if(loading){refreshPending=true;return;}loading=true;const token=++request;
    try{const q=new URLSearchParams({status:status.value,search:search.value,page:String(page),scope,...(date.value?{date:date.value}:{})});const [data,occ]=await Promise.all([api('/bookings?'+q),api('/booking/occupancies'+(date.value?'?date='+date.value:''))]);if(token===request&&!signal.aborted){if(page>1&&data.total<=(page-1)*50){page=1;refreshPending=true;}else{render(data,occ);if(!keepError)notice.textContent='';}}}catch(e){showError(e);}finally{loading=false;if(refreshPending){refreshPending=false;refresh();}}
  }
  const tools=el('div',null,{class:'booking-management-actions'});
  const workingTools=[button('Новая бронь',()=>manual('RESERVATION'),true),button('Отметить занятость',()=>manual('OCCUPIED')),button('Заблокировать столик',()=>manual('BLOCKED'))];
  tools.append(...workingTools,button('Обновить',()=>refresh()),archiveToggle);
  toolbar.append(field('Дата (все, если пусто)',date),field('Статус',status),field('Поиск',search));
  for(const n of [date,status,search])n.addEventListener('change',()=>{page=1;refresh();});
  root.replaceChildren(counter,tools,toolbar,notice,formArea,list,nav,blocks);refresh();
  const poll=setInterval(()=>refresh(),10000),timer=setInterval(tick,1000);
  signal.addEventListener('abort',()=>{clearInterval(poll);clearInterval(timer);},{once:true});
}

const el=(tag,text,attrs={})=>{
  const node=document.createElement(tag);if(text!=null)node.textContent=text;
  for(const [key,value] of Object.entries(attrs)){if(key==='class')node.className=value;else if(key==='checked'||key==='disabled')node[key]=value;else node.setAttribute(key,value);}
  return node;
};
const field=(label,node)=>{const wrap=el('label',null,{class:'booking-config-field'});wrap.append(el('span',label),node);return wrap;};
const number=(value,min,max)=>el('input',null,{type:'number',value,min,max,required:''});
const check=value=>el('input',null,{type:'checkbox',checked:value});
const button=(text,type='button')=>el('button',text,{type,class:'btn'});
const clock=minute=>String(Math.floor(minute%1440/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
const minute=time=>{const [h,m]=time.split(':').map(Number);return h*60+m;};
const days=['Понедельник','Вторник','Среда','Четверг','Пятница','Суббота','Воскресенье'];
const statuses={available:'Свободен',held:'Временно зарезервирован',busy:'Занят',blocked:'Заблокирован',unavailable:'Недоступен'};
const path='/api/v1/admin/booking';
async function api(url,signal,body){
  const response=await fetch(path+url,{signal,cache:'no-store',...(body?{method:'PATCH',headers:{'Content-Type':'application/json','X-CSRF-Token':document.querySelector('input[name=csrf]').value},body:JSON.stringify(body)}:{})});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error?.message||'Запрос не выполнен.');
  return data.data;
}
function periodControls(row){
  const open=el('input',null,{type:'time',value:clock(row.opensMinute??660),required:''});
  const close=el('input',null,{type:'time',value:clock(row.closesMinute??1500),required:''});
  const next=check((row.closesMinute??1500)>=1440);
  return {open,close,next,read:()=>({opensMinute:minute(open.value),closesMinute:minute(close.value)+(next.checked?1440:0)})};
}
function settingsForm(root,data,signal){
  const form=el('form'),grid=el('div',null,{class:'booking-config-grid'}),notice=el('p',null,{role:'status',class:'muted'});
  const controls={};const s=data.settings;
  const specs=[['visitDurationMinutes','Длительность визита по умолчанию, мин.',15,720],['confirmationTimeoutMinutes','Ожидание подтверждения, мин.',1,120],['cleanupDurationMinutes','Уборка, мин.',0,120],['bookingHorizonDays','Горизонт записи, дней',1,90]];
  for(const [key,label,min,max] of specs){controls[key]=number(s[key],min,max);grid.append(field(label,controls[key]));}
  const step=el('select');for(const n of [15,30])step.append(new Option(n+' минут',n));step.value=s.bookingSlotMinutes;grid.append(field('Шаг времени',step));
  const online=check(s.onlineBookingEnabled);
  form.append(el('h2','Параметры бронирования'),grid,field('Показывать доступность на сайте',online),el('p','Приём онлайн-заявок зависит от настроек и окружения. Длительность конкретного визита можно изменить при подтверждении или создании брони.',{class:'muted'}));
  const weekly=el('div'),special=el('div'),weeklyRows=[],specialRows=[];
  function weeklyRow(row){
    const wrapper=el('div',null,{class:'booking-config-row'}),day=el('select');
    days.forEach((name,i)=>day.append(new Option(name,i+1)));day.value=row.weekday;
    const c=periodControls(row),remove=button('Удалить');remove.addEventListener('click',()=>{wrapper.remove();weeklyRows.splice(weeklyRows.indexOf(record),1);});
    const record={read:()=>({weekday:Number(day.value),...c.read()})};weeklyRows.push(record);
    wrapper.append(field('День',day),field('Открытие',c.open),field('Закрытие',c.close),field('Закрытие на следующий день',c.next),remove);weekly.append(wrapper);
  }
  function specialRow(row){
    const wrapper=el('div',null,{class:'booking-config-row'}),date=el('input',null,{type:'date',value:row.date??'',required:''}),closed=check(row.closed??true),c=periodControls(row);
    const refresh=()=>{for(const node of [c.open,c.close,c.next])node.disabled=closed.checked;};closed.addEventListener('change',refresh);refresh();
    const remove=button('Удалить');remove.addEventListener('click',()=>{wrapper.remove();specialRows.splice(specialRows.indexOf(record),1);});
    const record={read:()=>({date:date.value,closed:closed.checked,...(closed.checked?{opensMinute:null,closesMinute:null}:c.read())})};specialRows.push(record);
    wrapper.append(field('Дата',date),field('Закрыто',closed),field('Открытие',c.open),field('Закрытие',c.close),field('Следующий день',c.next),remove);special.append(wrapper);
  }
  const add=button('Добавить интервал'),addSpecial=button('Добавить исключение'),suggest=button('Заполнить график 11:00–01:00');
  add.addEventListener('click',()=>weeklyRow({weekday:1}));addSpecial.addEventListener('click',()=>specialRow({}));
  suggest.addEventListener('click',()=>{if(weeklyRows.length&&!confirm('Заменить текущий график черновиком?'))return;weekly.replaceChildren();weeklyRows.length=0;days.forEach((_,i)=>weeklyRow({weekday:i+1,opensMinute:660,closesMinute:1500}));});
  data.workingHours.forEach(weeklyRow);data.exceptions.forEach(specialRow);
  form.append(el('h2','Рабочее расписание'),el('p','Без интервалов ресторан закрыт. Проверьте график перед сохранением.',{class:'muted'}),weekly,add,suggest,el('h2','Исключения по датам'),special,addSpecial);
  const save=button('Сохранить настройки','submit');form.append(el('hr'),save,notice);root.replaceChildren(form);
  form.addEventListener('submit',async e=>{
    e.preventDefault();save.disabled=true;notice.textContent='Сохранение…';
    try{
      const payload={version:s.bookingConfigVersion,bookingSlotMinutes:Number(step.value),onlineBookingEnabled:online.checked,workingHours:weeklyRows.map(x=>x.read()),exceptions:specialRows.map(x=>x.read())};
      for(const [key,node] of Object.entries(controls))payload[key]=Number(node.value);
      const updated=await api('/settings',signal,payload);if(signal.aborted)return;s.bookingConfigVersion=updated.settings.bookingConfigVersion;notice.textContent='Настройки сохранены.';
    }catch(error){if(!signal.aborted)notice.textContent=error.message;}finally{save.disabled=false;}
  });
}
function hallsForm(root,data,signal){
  const form=el('form'),notice=el('p',null,{role:'status',class:'muted'}),configRows=[],hallRows=[],stateNodes=new Map();
  const canManage=data.canManage;
  const filter=el('div',null,{class:'booking-config-grid'}),date=el('input',null,{type:'date'}),time=el('select'),guests=number(2,1,99),refresh=button('Проверить доступность'),status=el('p',null,{role:'status',class:'muted'});
  filter.append(field('Дата',date),field('Время',time),field('Гостей',guests),refresh);
  form.append(el('h2','Доступность столиков'),filter,status,el('p','Вместимость из схемы предварительная. Проверьте её перед активацией столиков. Состояния относятся к выбранному интервалу.',{class:'muted'}));
  for(const h of data.halls){
    const section=el('section',null,{class:'booking-hall-section'}),active=check(h.active);active.disabled=!canManage;
    hallRows.push({id:h.id,active});
    section.append(el('h2',h.name),field('Зал активен',active));
    const map=el('div',null,{class:'booking-admin-map'}),image=el('img',null,{src:'/site/img/booking/'+h.planKey+'.webp',alt:h.name});map.append(image);
    const tableList=el('div',null,{class:'booking-config-tables'});
    for(const t of [...h.tables].sort((a,b)=>Number(a.number)-Number(b.number))){
      const cap=number(t.capacity,1,99),enabled=check(t.active),online=check(t.onlineBookingEnabled);
      for(const c of [cap,enabled,online])c.disabled=!canManage;
      if(canManage){const sync=()=>{if(!enabled.checked)online.checked=false;online.disabled=!enabled.checked;};enabled.addEventListener('change',sync);sync();}
      const row=el('div',null,{class:'booking-config-table'}),badge=el('span','—',{class:'booking-state'});
      row.append(el('strong','Стол № '+t.number),field('Мест',cap),field('Активен',enabled),field('Онлайн',online),badge);tableList.append(row);
      const point=el('span',t.number,{class:'booking-admin-point'});
      if(t.layout?.zone){point.style.left=t.layout.zone.x+'%';point.style.top=t.layout.zone.y+'%';map.append(point);}
      stateNodes.set(h.planKey+':'+t.number,{badge,point});
      configRows.push({id:t.id,capacity:cap,active:enabled,online});
    }
    section.append(map,tableList);form.append(section);
  }
  let loadId=0;
  async function load(){
    const id=++loadId;status.textContent='Проверяем…';refresh.disabled=true;
    for(const {badge,point} of stateNodes.values()){badge.textContent='—';badge.dataset.state='';point.dataset.state='';}
    try{
      const q=new URLSearchParams({guests:guests.value});if(date.value)q.set('date',date.value);if(time.value)q.set('time',time.value);
      const result=await api('/availability?'+q,signal);if(signal.aborted||id!==loadId)return;
      date.min=result.minDate;date.max=result.maxDate;date.value=result.date;time.replaceChildren(...result.slots.map(x=>new Option(x,x)));time.value=result.time??'';
      for(const t of result.tables){const item=stateNodes.get(t.zone+':'+t.id);if(item){item.badge.textContent=statuses[t.status];item.badge.dataset.state=t.status;item.point.dataset.state=t.status;}}
      status.textContent=result.time?'Свободных: '+result.tables.filter(t=>t.status==='available').length:'На эту дату нет доступных интервалов по расписанию.';
    }catch(error){if(!signal.aborted&&id===loadId)status.textContent=error.message;}finally{if(id===loadId)refresh.disabled=false;}
  }
  refresh.addEventListener('click',load);date.addEventListener('change',load);time.addEventListener('change',load);guests.addEventListener('change',load);
  if(canManage){
    const save=button('Сохранить залы и столики','submit');form.append(save,notice);
    form.addEventListener('submit',async e=>{
      e.preventDefault();save.disabled=true;notice.textContent='Сохранение…';
      try{
        const result=await api('/halls',signal,{version:data.version,halls:hallRows.map(x=>({id:x.id,active:x.active.checked})),tables:configRows.map(x=>({id:x.id,capacity:Number(x.capacity.value),active:x.active.checked,onlineBookingEnabled:x.online.checked}))});
        if(signal.aborted)return;data.version=result.version;notice.textContent='Залы и столики сохранены.';load();
      }catch(error){if(!signal.aborted)notice.textContent=error.message;}finally{save.disabled=false;}
    });
  }else form.addEventListener('submit',e=>e.preventDefault());
  root.replaceChildren(form);load();
}
export async function initBookingFoundation(main,signal){
  const root=main.querySelector('[data-booking-admin]');if(!root)return;
  const type=root.dataset.bookingAdmin;
  try{const data=await api('/'+type,signal);if(signal.aborted)return;(type==='settings'?settingsForm:hallsForm)(root,data,signal);}
  catch(error){if(!signal.aborted)root.replaceChildren(el('p',error.message,{role:'alert'}));}
}

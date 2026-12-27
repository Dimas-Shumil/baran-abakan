import { plans, zoneFor, photoFor } from './booking-data.js';
import { previewAvailability, validContact } from './booking-preview.js';
import { fetchAvailability } from './booking-availability.js';

export function initBooking(root, locale='ru') {
  if(!root)return;
  const en=locale==='en',live=root.dataset.bookingMode==='live';
  const labels=en?{
    left:'Left hall',right:'Right hall',fireplace:'Fireplace hall',vip:'VIP hall',
    table:'Table',available:'Suitable',busy:'Occupied',held:'Temporarily reserved',blocked:'Blocked',unavailable:'Not suitable',selected:'Selected',
    choose:'Choose a table',prompt:'Tap a suitable table on the plan.',any:'Any available table',
    anyDescription:'A suitable table will be chosen when online reservations are connected.',zoom:'Enlarge plan',shrink:'Reduce plan',
    zonePhoto:'Photo of the dining area',
    noSlots:'No remaining time slots for this date.',noTables:'No suitable tables for this party size.',
    count:n=>'Suitable tables: '+n,capacity:n=>'Up to '+n+' guests',sent:()=> 'Details checked. No reservation was sent.',
    invalid:'Check the date, time and contact details.'
  }:{
    left:'Левый зал',right:'Правый зал',fireplace:'Каминный зал',vip:'VIP-зал',
    table:'Стол №',available:'Подходит',busy:'Занят',held:'Временно зарезервирован',blocked:'Заблокирован',unavailable:'Не подходит',selected:'Выбран',
    choose:'Выберите столик',prompt:'Нажмите на подходящий столик на схеме.',any:'Любой свободный столик',
    anyDescription:'Подберём подходящий столик после подключения онлайн-бронирования.',zoom:'Увеличить схему',shrink:'Уменьшить схему',
    zonePhoto:'Фото зоны ресторана',
    noSlots:'На эту дату больше нет времени для бронирования.',noTables:'Для этого числа гостей нет подходящих столиков.',
    count:n=>'Подходящих столиков: '+n,capacity:n=>'До '+n+' гостей',sent:()=> 'Данные проверены. Заявка не отправлена — онлайн-бронирование пока не подключено.',
    invalid:'Проверьте дату, время и контактные данные.'
  };
  const get=name=>root.querySelector('[data-booking-'+name+']');
  const media=matchMedia('(max-width: 760px)');
  const map=get('map'),plan=get('plan'),layer=get('tables'),viewport=get('viewport'),photo=get('photo'),figure=get('photo-wrap'),select=get('select'),zoom=get('zoom');
  const date=get('date'),time=get('time'),guests=get('guests'),form=get('form'),submit=form.querySelector('button[type="submit"]'),result=get('result');
  const zoneButtons=[...root.querySelectorAll('[data-booking-zone]')];
  let zone='left',selected=null,any=false,enlarged=false,availability=new Map(),ready=false,request;
  const liveDisabled=en?'Online availability is not enabled yet.':'Онлайн-доступность пока не включена.';
  const liveError=en?'Availability is temporarily unavailable.':'Доступность временно недоступна.';
  const tableName=id=>labels.table+' '+id;
  const currentPlan=()=>media.matches?zone:'all';
  const status=id=>ready?availability.get(id)?.status??'unavailable':'unavailable';
  const count=()=>[...availability.values()].filter(t=>t.status==='available').length;
  function updateSelection(){
    if(ready&&selected&&status(selected)!=='available')selected=null;
    if(ready&&any&&!count())any=false;
    layer.querySelectorAll('button').forEach(button=>{
      const id=Number(button.dataset.table),active=selected===id,st=status(id),capacity=availability.get(id)?.capacity;
      button.disabled=st!=='available';
      button.dataset.availability=st;
      button.setAttribute('aria-pressed',String(active));
      button.setAttribute('aria-label',tableName(id)+', '+(capacity?labels.capacity(capacity)+', ':'')+(active?labels.selected:labels[st]));
    });
    [...select.options].forEach(option=>{
      const id=Number(option.value);
      if(!id)return;
      const t=availability.get(id);
      option.disabled=status(id)!=='available';
      option.textContent=tableName(id)+(t?.capacity?' · '+labels.capacity(t.capacity):'')+(status(id)!=='available'?' — '+labels[status(id)]:'');
    });
    select.disabled=!ready;
    select.value=selected&&plans[currentPlan()].tables.some(t=>t.id===selected)?String(selected):'';
    const anyButton=get('any');anyButton.disabled=!ready||!count();anyButton.setAttribute('aria-pressed',String(any));
    get('heading').textContent=selected?tableName(selected):any?labels.any:labels.choose;
    get('description').textContent=selected?labels[zoneFor(selected)]+' · '+labels.capacity(availability.get(selected)?.capacity):any?labels.anyDescription:labels.prompt;
    figure.hidden=!selected||media.matches;
    if(selected&&!media.matches){
      const src=photoFor(selected);if(photo.getAttribute('src')!==src)photo.setAttribute('src',src);
      photo.alt=labels.zonePhoto+': '+labels[zoneFor(selected)];
    }
    submit.disabled=live||!ready||(!selected&&!any)||!time.value;
  }
  function choose(id){
    if((id&&status(id)!=='available'))return;
    selected=id;any=false;if(id)zone=zoneFor(id);updateSelection();
  }
  function setZoom(value){
    enlarged=value;viewport.classList.toggle('is-enlarged',enlarged);
    zoom.setAttribute('aria-pressed',String(enlarged));zoom.textContent=enlarged?labels.shrink:labels.zoom;
    if(!enlarged){viewport.scrollLeft=0;viewport.scrollTop=0;}
  }
  function renderPlan(){
    const key=currentPlan(),data=plans[key];
    plan.style.setProperty('--plan-ratio',data.width+' / '+data.height);plan.dataset.zone=key;
    map.width=data.width;map.height=data.height;const src='/site/img/booking/'+key+'.webp';if(map.getAttribute('src')!==src)map.src=src;
    zoneButtons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.bookingZone===zone)));
    const buttons=document.createDocumentFragment(),options=document.createDocumentFragment();options.append(new Option(labels.choose,''));
    for(const table of [...data.tables].sort((a,b)=>a.id-b.id)){
      const button=document.createElement('button');button.type='button';button.className='booking__table'+(table.round?' booking__table--round':'');button.dataset.table=table.id;
      for(const prop of ['x','y','w','h'])button.style.setProperty('--'+prop,table[prop]+'%');
      const badge=document.createElement('span');badge.textContent=table.id;button.append(badge);button.addEventListener('click',()=>choose(table.id));buttons.append(button);
      options.append(new Option(tableName(table.id),String(table.id)));
    }
    layer.replaceChildren(buttons);select.replaceChildren(options);
    zoom.hidden=!media.matches||key!=='right';setZoom(false);updateSelection();
  }
  async function refresh({reset=false}={}){
    if(reset){selected=null;any=false;result.textContent='';}
    const params={date:date.value,time:time.value,guests:guests.value};
    let data;
    if(live){
      request?.abort();const current=new AbortController();request=current;ready=false;updateSelection();
      get('status').textContent=en?'Checking availability…':'Проверяем доступность…';
      try{data=await fetchAvailability(params,current.signal);if(current.signal.aborted)return;}
      catch(error){if(current.signal.aborted)return;availability.clear();ready=false;selected=null;any=false;date.disabled=false;guests.disabled=false;time.disabled=true;get('status').textContent=liveError;updateSelection();return;}
    }else data=previewAvailability(params);
    if((date.value&&date.value!==data.date)||(time.value&&time.value!==data.time)){selected=null;any=false;}
    date.min=data.minDate;date.max=data.maxDate;date.value=data.date;
    time.replaceChildren(...data.slots.map(slot=>new Option(slot,slot)));
    time.value=data.time??'';
    availability=new Map(data.tables.map(t=>[t.id,t]));ready=true;
    date.disabled=false;guests.disabled=false;time.disabled=!data.slots.length;
    if(live&&data.enabled&&data.maxGuests>0){
      const size=Math.max(data.maxGuests,Number(guests.value));
      if(guests.options.length!==size){const value=guests.value;guests.replaceChildren(...Array.from({length:size},(_,i)=>new Option(String(i+1),String(i+1))));guests.value=value;}
    }
    get('status').textContent=live&&!data.enabled?liveDisabled:!data.slots.length?labels.noSlots:count()?labels.count(count()):labels.noTables;
    if(live&&data.enabled)get('status').textContent+=' '+(en?'Requests are not accepted yet.':'Заявки пока не принимаются.');
    updateSelection();
  }
  zoneButtons.forEach(button=>button.addEventListener('click',()=>{
    const next=button.dataset.bookingZone;if(next===zone)return;zone=next;
    if(selected&&zoneFor(selected)!==zone)selected=null;any=false;renderPlan();
  }));
  select.addEventListener('change',()=>choose(Number(select.value)||null));
  get('any').addEventListener('click',()=>{selected=null;any=!any;updateSelection();});
  zoom.addEventListener('click',()=>setZoom(!enlarged));
  for(const field of [date,time,guests])field.addEventListener('change',()=>refresh({reset:true}));
  form.addEventListener('submit',event=>{
    event.preventDefault();
    // Только проверка введённых данных: сеть и хранилища не используются.
    if(live||!ready||(!selected&&!any)||!form.reportValidity())return;
    if(!validContact(form.elements.name.value,form.elements.phone.value)){
      result.textContent=labels.invalid;return;
    }
    result.textContent=labels.sent();
    form.reset();
  });
  for(const name of ['name','phone','consent'])form.elements[name].disabled=live;
  if(media.addEventListener)media.addEventListener('change',renderPlan);else media.addListener(renderPlan);
  renderPlan();refresh();setInterval(()=>{if(!document.hidden&&(ready||live))refresh();},30000);
}

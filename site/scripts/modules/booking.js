import { plans, zoneFor, photoFor } from './booking-data.js';
import { previewAvailability, validContact } from './booking-preview.js';
import { fetchAvailability } from './booking-availability.js';
import { bookingKey, sendBooking, fetchBookingStatus, validReceipt, saveReceipt, loadReceipt, clearReceipt } from './booking-submit.js';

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
  let accepting=false,sending=false,uncertain=false,attempt=null;
  const receiptPanel=document.createElement('p');
  receiptPanel.className='booking__result booking__receipt';receiptPanel.hidden=true;
  receiptPanel.setAttribute('role','status');receiptPanel.setAttribute('aria-live','polite');result.after(receiptPanel);
  let receipt=null,receiptStatus=null,receiptRequest=null,nextReceiptCheck=0;
  function showReceipt(data){
    receiptStatus=data;receiptPanel.hidden=false;receiptPanel.dataset.state=data.status;
    const message=data.status==='CANCELLED'?(en?'Your reservation was cancelled or expired.':'Заявка отменена или истёк срок подтверждения.'):
      data.status==='CONFIRMED'?(en?'Your reservation is confirmed.':'Ваша бронь подтверждена!'):
        (en?'Request received! Waiting for confirmation.':'Заявка принята! Ожидает подтверждения администратора.');
    const visit=new Date(data.startsAt),when=Number.isFinite(visit.getTime())?new Intl.DateTimeFormat(en?'en-GB':'ru-RU',{timeZone:'Asia/Krasnoyarsk',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}).format(visit):'';
    const text=message+(when?' · '+when:'');
    if(receiptPanel.textContent!==text)receiptPanel.textContent=text;
  }
  function rememberReceipt(data){
    receiptRequest?.abort();receiptRequest=null;
    if(!validReceipt(data))return false;
    receipt={id:data.id,statusToken:data.statusToken};nextReceiptCheck=0;
    saveReceipt(receipt);
    showReceipt(data);return true;
  }
  async function checkReceipt(){
    if(!receipt||receiptRequest||document.hidden||Date.now()<nextReceiptCheck)return;
    if(receiptStatus?.status==='CANCELLED'||receiptStatus?.status==='CONFIRMED'&&new Date(receiptStatus.endsAt).getTime()<=Date.now())return;
    const current=new AbortController(),saved=receipt;receiptRequest=current;
    const timeout=setTimeout(()=>current.abort(),10000);
    try{
      const data=await fetchBookingStatus(saved,current.signal);
      if(receipt!==saved||current.signal.aborted)return;
      showReceipt(data);
      nextReceiptCheck=data.status==='CONFIRMED'?Date.now()+10000:0;
    }catch(error){
      if(receipt!==saved)return;
      nextReceiptCheck=Date.now()+10000;
      receiptPanel.hidden=false;receiptPanel.dataset.state='UNAVAILABLE';
      receiptPanel.textContent=en?'Could not update your reservation status. We will try again.':'Не удалось обновить статус заявки. Повторим проверку.';
      if(error.status===404){receipt=null;receiptStatus=null;receiptPanel.textContent=en?'Reservation status link is no longer available.':'Проверка статуса этой заявки больше недоступна.';clearReceipt();}
    }finally{clearTimeout(timeout);if(receiptRequest===current)receiptRequest=null;}
  }
  const locked=()=>sending||uncertain;
  const liveDisabled=en?'Online availability is not enabled yet.':'Онлайн-доступность пока не включена.';
  const liveError=en?'Availability is temporarily unavailable.':'Доступность временно недоступна.';
  const tableName=id=>labels.table+' '+id;
  const currentPlan=()=>media.matches?zone:'all';
  const status=id=>ready?availability.get(id)?.status??'unavailable':'unavailable';
  const count=()=>[...availability.values()].filter(t=>t.status==='available').length;
  function updateSelection(){
    if(!locked()&&ready&&selected&&status(selected)!=='available')selected=null;
    if(!locked()&&ready&&any&&!count())any=false;
    layer.querySelectorAll('button').forEach(button=>{
      const id=Number(button.dataset.table),active=selected===id,st=status(id),capacity=availability.get(id)?.capacity;
      button.disabled=locked()||st!=='available';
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
    select.disabled=locked()||!ready;
    select.value=selected&&plans[currentPlan()].tables.some(t=>t.id===selected)?String(selected):'';
    const anyButton=get('any');anyButton.disabled=locked()||!ready||!count();anyButton.setAttribute('aria-pressed',String(any));
    get('heading').textContent=selected?tableName(selected):any?labels.any:labels.choose;
    get('description').textContent=selected?labels[zoneFor(selected)]+' · '+labels.capacity(availability.get(selected)?.capacity):any?(live?(en?'The host will choose a suitable table when confirming your request.':'Хостес подберёт подходящий столик при подтверждении заявки.'):labels.anyDescription):labels.prompt;
    figure.hidden=!selected||media.matches;
    if(selected&&!media.matches){
      const src=photoFor(selected);if(photo.getAttribute('src')!==src)photo.setAttribute('src',src);
      photo.alt=labels.zonePhoto+': '+labels[zoneFor(selected)];
    }
    if(live){
      for(const field of [date,time,guests])field.disabled=locked()||(field===time&&(!ready||!time.value));
      for(const name of ['name','phone','consent'])form.elements[name].disabled=locked()||!accepting||!ready;
      zoneButtons.forEach(b=>b.disabled=locked());
      submit.textContent=sending?(en?'Sending…':'Отправляем…'):uncertain?(en?'Retry request':'Повторить отправку'):(en?'Send request':'Отправить заявку');
    }
    submit.disabled=sending||(!uncertain&&((live&&!accepting)||!ready||(!selected&&!any)||!time.value));
  }
  function choose(id){
    if(locked()||(id&&status(id)!=='available'))return;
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
  async function refresh({reset=false,background=false}={}){
    if(locked()||background&&request)return;
    if(reset){selected=null;any=false;result.textContent='';attempt=null;}
    const params={date:date.value,time:time.value,guests:guests.value};
    let data;
    if(live){
      request?.abort();const current=new AbortController();request=current;
      if(!background||!ready){ready=false;accepting=false;updateSelection();get('status').textContent=en?'Checking availability…':'Проверяем доступность…';}
      let timedOut=false;const timeout=setTimeout(()=>{timedOut=true;current.abort();},10000);
      try{data=await fetchAvailability(params,current.signal);if(current.signal.aborted||locked())return;}
      catch(error){if((current.signal.aborted&&!timedOut)||request!==current||locked())return;availability.clear();ready=false;accepting=false;selected=null;any=false;date.disabled=false;guests.disabled=false;time.disabled=true;get('status').textContent=liveError;updateSelection();return;}
      finally{clearTimeout(timeout);if(request===current)request=null;}
    }else data=previewAvailability(params);
    if((date.value&&date.value!==data.date)||(time.value&&time.value!==data.time)){selected=null;any=false;}
    date.min=data.minDate;date.max=data.maxDate;date.value=data.date;
    if(time.options.length!==data.slots.length||[...time.options].some((o,i)=>o.value!==data.slots[i]))time.replaceChildren(...data.slots.map(slot=>new Option(slot,slot)));
    time.value=data.time??'';
    availability=new Map(data.tables.map(t=>[t.id,t]));ready=true;accepting=live&&data.enabled&&data.acceptingBookings;
    const note=root.querySelector('.booking__note');
    if(live&&note)note.textContent=accepting?(en?'Choose a table and send a reservation request.':'Выберите подходящий столик и отправьте заявку на бронирование.'):(en?'Online requests are not accepted yet.':'Онлайн-заявки пока не принимаются.');
    date.disabled=false;guests.disabled=false;time.disabled=!data.slots.length;
    if(live&&data.enabled&&data.maxGuests>0){
      const size=Math.max(data.maxGuests,Number(guests.value));
      if(guests.options.length!==size){const value=guests.value;guests.replaceChildren(...Array.from({length:size},(_,i)=>new Option(String(i+1),String(i+1))));guests.value=value;}
    }
    get('status').textContent=live&&!data.enabled?liveDisabled:!data.slots.length?labels.noSlots:count()?labels.count(count()):labels.noTables;
    if(live&&data.enabled&&!accepting)get('status').textContent+=' '+(en?'Requests are not accepted yet.':'Заявки пока не принимаются.');
    updateSelection();
  }
  zoneButtons.forEach(button=>button.addEventListener('click',()=>{
    if(locked())return;
    const next=button.dataset.bookingZone;if(next===zone)return;zone=next;
    if(selected&&zoneFor(selected)!==zone)selected=null;any=false;renderPlan();
  }));
  select.addEventListener('change',()=>choose(Number(select.value)||null));
  get('any').addEventListener('click',()=>{if(locked())return;selected=null;any=!any;updateSelection();});
  zoom.addEventListener('click',()=>setZoom(!enlarged));
  for(const field of [date,time,guests])field.addEventListener('change',()=>refresh({reset:true}));
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(sending)return;
    if(!uncertain){
      if(!ready||(!selected&&!any)||!form.reportValidity()||(live&&!accepting))return;
      if(!validContact(form.elements.name.value,form.elements.phone.value)){
        result.textContent=labels.invalid;return;
      }
    }
    if(!live){
      result.textContent=labels.sent();form.reset();return;
    }
    if(!attempt){
      const tableId=any?null:availability.get(selected)?.tableId;
      if(!any&&!tableId)return;
      attempt={key:bookingKey(),payload:{date:date.value,time:time.value,guests:Number(guests.value),tableId,
        name:form.elements.name.value,phone:form.elements.phone.value,consent:form.elements.consent.checked,website:form.elements.website.value}};
    }
    request?.abort();request=null;sending=true;updateSelection();
    let refreshAfter=false;
    try{
      const data=await sendBooking(attempt.payload,attempt.key);
      uncertain=false;attempt=null;selected=null;any=false;form.reset();refreshAfter=true;
      if(rememberReceipt(data)){result.textContent='';checkReceipt();}
      else result.textContent=data.status==='CANCELLED'?(en?'This request has expired. Please create a new request.':'Срок заявки истёк. Создайте новую заявку.'):
        data.status==='CONFIRMED'?(en?'Your reservation is confirmed.':'Бронирование подтверждено.'):
        (en?'Request received! The host will call you to confirm.':'Заявка принята! Администратор свяжется с вами для подтверждения.');
    }catch(error){
      if(error.status===400||error.status===409||error.status===403||error.status===413){
        uncertain=false;attempt=null;refreshAfter=error.status===409;
        result.textContent=error.code==='DUPLICATE_BOOKING'?(en?'A matching request already exists.':'Такая заявка уже существует.'):refreshAfter?(en?'The selected time or table is no longer available.':'Выбранное время или столик недоступны. Выберите другой вариант.'):labels.invalid;
      }else if(error.status===429&&!uncertain){
        // Сервер отказал до создания заявки; повтор возможен с теми же данными.
        attempt=null;result.textContent=en?'Too many requests. Try again later.':'Слишком много запросов. Попробуйте позже.';
      }else{
        uncertain=true;
        result.textContent=en?'Could not verify the result. Retry the same request without creating a duplicate.':'Не удалось проверить результат. Повторите отправку той же заявки.';
      }
    }finally{
      sending=false;updateSelection();if(refreshAfter)refresh();
    }
  });
  for(const name of ['name','phone','consent'])form.elements[name].disabled=live;
  if(live){
    form.querySelector('.booking__consent span').textContent=en?'I agree to the use of my name and phone number to contact me about this request.':'Согласен на обработку имени и телефона для связи по заявке.';
  }
  if(media.addEventListener)media.addEventListener('change',renderPlan);else media.addListener(renderPlan);
  renderPlan();refresh();
  if(live){
    receipt=loadReceipt();
    checkReceipt();
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){refresh({background:true});checkReceipt();}});
    setInterval(()=>{if(!document.hidden){refresh({background:true});checkReceipt();}},5000);
  }else setInterval(()=>{if(!document.hidden&&ready)refresh();},30000);
}

// Рабочий модуль контента. Пользовательский текст выводится только через DOM.
const api='/api/v1/admin/publications';
const kinds={events:'EVENT',promotions:'PROMOTION',news:'NEWS'};
const statuses={DRAFT:'Черновик',PUBLISHED:'Опубликовано',ARCHIVED:'Архив'};
const dateLabels={publishedAt:'Дата публикации',visibleFrom:'Актуально с',visibleUntil:'Актуально до',eventStartsAt:'Начало мероприятия'};
const zone='Asia/Krasnoyarsk';
const displayDate=value=>value?new Intl.DateTimeFormat('ru-RU',{timeZone:zone,dateStyle:'short',timeStyle:'short'}).format(new Date(value)):'—';
const localDate=value=>{
  if(!value)return '';
  const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date(value));
  return parts.replace(' ','T');
};
function utcDate(value){
  if(!value)return null;
  // Красноярский часовой пояс (Абакан, UTC+07:00); часовой пояс устройства не участвует.
  return new Date(value+(value.length===16?':00':'')+'+07:00').toISOString();
}
function el(tag,props={},...children){
  const node=document.createElement(tag);
  for(const [key,val] of Object.entries(props)){
    if(key==='class')node.className=val;else if(key==='text')node.textContent=val;
    else if(key==='onClick')node.addEventListener('click',val);
    else if(key==='onChange')node.addEventListener('change',val);
    else if(val!==null&&val!==undefined)node.setAttribute(key,String(val));
  }
  for(const child of children)if(child!==null&&child!==undefined)node.append(child);
  return node;
}
const button=(text,onClick,primary=false)=>el('button',{type:'button',class:'btn'+(primary?' primary':''),text,onClick});
function field(label,input){return el('label',{},label,input);}
function select(options,value=''){
  const node=el('select');
  for(const [key,label] of options)node.append(el('option',{value:key,text:label}));
  node.value=value;return node;
}
function statusLabel(row){
  if(row.status!=='PUBLISHED')return statuses[row.status];
  const now=Date.now();
  if(row.visibleUntil&&Date.parse(row.visibleUntil)<=now||row.eventStartsAt&&Date.parse(row.eventStartsAt)<now)return 'Срок истёк';
  if(Date.parse(row.publishedAt)>now||row.visibleFrom&&Date.parse(row.visibleFrom)>now)return 'Запланировано';
  return statuses.PUBLISHED;
}
async function request(path='',{method='GET',data,signal}={}){
  const headers={Accept:'application/json'};
  if(data!==undefined){
    headers['Content-Type']='application/json';
    headers['X-CSRF-Token']=document.querySelector('form[action="/api/v1/admin/auth/logout"] input[name="csrf"]')?.value??'';
  }
  const response=await fetch(api+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data),signal,cache:'no-store',credentials:'same-origin'});
  if(response.status===401){location.assign('/admin/login');throw new Error('Войдите повторно.');}
  const result=await response.json().catch(()=>null);
  if(!response.ok)throw new Error(result?.error?.message||('Ошибка запроса ('+response.status+').'));
  return result;
}
export function initPublications(main,signal){
  const host=main.querySelector('[data-publications]');
  const kind=kinds[main.querySelector('[data-page]')?.dataset.page];
  if(!host||!kind)return;
  let page=1,sequence=0;
  let imageOptions=null;
  const active=()=>host.isConnected&&!signal?.aborted;
  const filter=select([['','Все статусы'],...Object.entries(statuses)]);
  const notice=el('p',{class:'notice',role:'status',hidden:''});
  const table=el('div');
  const pagination=el('div',{class:'dialog-actions'});
  const create=button('Создать публикацию',()=>editor(null),true);
  const retry=button('Обновить',()=>load());
  host.replaceChildren(el('div',{class:'toolbar'},field('Статус',filter),create,retry),notice,table,pagination);
  filter.addEventListener('change',()=>{page=1;load();});
  function message(text=''){notice.textContent=text;notice.hidden=!text;}
  async function load(){
    const seq=++sequence;
    table.setAttribute('aria-busy','true');
    pagination.replaceChildren();
    table.replaceChildren(el('p',{role:'status',text:'Загрузка публикаций…'}));
    try{
      const res=await request('?'+new URLSearchParams({type:kind,page:String(page),limit:'20',...(filter.value?{status:filter.value}:{})}),{signal});
      if(!active()||seq!==sequence)return;
      if(!res.data.length&&page>1){page--;return load();}
      const headings=['Материал','Дата публикации','Актуальность','Статус','Действие'];
      const head=el('thead',{},el('tr',{},...headings.map(h=>el('th',{scope:'col',text:h}))));
      const body=el('tbody');
      for(const row of res.data){
        const title=row.translations.find(t=>t.locale==='RU')?.title||'Без заголовка';
        const cell=el('div',{class:'publication-cell'},row.imagePath?el('img',{src:row.imagePath,alt:'',loading:'lazy'}):null,el('strong',{text:title}));
        const until=row.visibleUntil?displayDate(row.visibleUntil):'Без срока';
        const action=button('Редактировать',()=>editor(row.id));
        const values=[cell,displayDate(row.publishedAt),until,el('span',{class:'badge '+row.status.toLowerCase(),text:statusLabel(row)}),action];
        const tr=el('tr');
        for(let i=0;i<values.length;i++)tr.append(el('td',{'data-label':headings[i]},values[i]));
        if(row.eventStartsAt)tr.firstChild.append(el('small',{text:'Начало: '+displayDate(row.eventStartsAt)}));
        body.append(tr);
      }
      table.replaceChildren(res.data.length?el('div',{class:'table-wrap'},el('table',{},head,body)):el('p',{class:'empty',text:'Публикаций пока нет.'}));
      const max=Math.max(1,Math.ceil(res.meta.total/res.meta.limit));
      const prev=button('Назад',()=>{page--;load();});
      const next=button('Далее',()=>{page++;load();});
      prev.disabled=page<=1;next.disabled=page>=max;
      pagination.replaceChildren(prev,el('span',{text:'Страница '+page+' из '+max}),next);
    }catch(error){if(active()&&seq===sequence&&error.name!=='AbortError'){table.replaceChildren();message(error.message);}}
    finally{if(seq===sequence)table.removeAttribute('aria-busy');}
  }
  let opening=false;
  async function editor(id){
    if(opening||host.querySelector('dialog'))return;
    opening=true;message();
    try{
      const [row,images]=await Promise.all([
        id?request('/'+id,{signal}).then(r=>r.data):Promise.resolve({type:kind,status:'DRAFT',translations:[]}),
        imageOptions?Promise.resolve(imageOptions):request('/images',{signal}).then(r=>r.data)
      ]);
      if(!active())return;
      imageOptions=images;openForm(row);
    }catch(e){if(active()&&e.name!=='AbortError')message(e.message);}
    finally{opening=false;}
  }
  function openForm(row){
    const archived=row.status==='ARCHIVED';
    const dialog=el('dialog',{'aria-labelledby':'publication-form-title'});
    const warning=el('p',{class:'notice',role:'alert',hidden:''});
    const form=el('form');
    const inputs={};
    const translationInputs={};
    const close=button('Закрыть',()=>dialog.close());
    const heading=el('div',{class:'dialog-heading'},el('h2',{id:'publication-form-title',text:row.id?'Редактирование публикации':'Новая публикация'}),close);
    for(const locale of ['RU','EN']){
      const t=row.translations.find(x=>x.locale===locale)||{};
      const group=el('fieldset',{class:'publication-fields'},el('legend',{text:locale}));
      const title=el('input',{type:'text',maxlength:150,value:t.title||''});
      const description=el('textarea',{maxlength:5000},t.description||'');
      const slug=el('input',{type:'text',maxlength:120,value:t.slug||'',pattern:'[a-z0-9]+(-[a-z0-9]+)*',placeholder:'nazvanie-publikacii'});
      translationInputs[locale]={title,description,slug};
      group.append(field('Заголовок',title),field('Описание',description),field('Адрес (slug)',slug));
      form.append(group);
    }
    const image=select([['','Без изображения'],...imageOptions.map(i=>[i.path,i.label])],row.imagePath||'');
    form.append(field('Изображение',image));
    const grid=el('div',{class:'form-grid'});
    for(const [key,label] of Object.entries(dateLabels)){
      if(key==='eventStartsAt'&&kind!=='EVENT')continue;
      const input=el('input',{type:'datetime-local',step:'1',min:'2000-01-01T00:00',max:'2100-12-31T23:59:59',value:localDate(row[key])});
      inputs[key]=input;
      grid.append(field(label,input));
    }
    form.append(el('p',{class:'muted',text:'Время Абакана (UTC+7). Без даты публикации черновик публикуется сразу после команды «Опубликовать».'}),grid,el('p',{text:'Статус: '+statusLabel(row)}),warning);
    const actions=el('div',{class:'dialog-actions'});
    const save=el('button',{type:'submit',class:'btn primary',text:row.id?'Сохранить':'Создать черновик'});
    if(!archived)actions.append(save);
    if(row.id&&row.status==='DRAFT')actions.append(button('Опубликовать',()=>transition('publish','Опубликовать сохранённую версию? Несохранённые изменения формы не попадут в публикацию.')));
    if(row.id&&!archived)actions.append(button('В архив',()=>transition('archive','Переместить сохранённую запись в архив?')));
    if(archived)actions.append(button('Восстановить в черновик',()=>transition('restore','Восстановить запись в черновик?')));
    if(row.id){
      const remove=button('Удалить',()=>{
        if(!confirm('Удалить публикацию навсегда? Она исчезнет с сайта, восстановить её будет нельзя.'))return;
        perform(()=>request('/'+row.id,{method:'DELETE',data:{version:row.version},signal}),'Публикация удалена.');
      });
      remove.classList.add('danger');
      actions.append(remove);
    }
    form.append(actions);
    if(archived)for(const control of form.querySelectorAll('input,textarea,select'))control.disabled=true;
    let busy=false;
    async function perform(task,success){
      if(busy)return;busy=true;warning.hidden=true;
      const controlState=Array.from(dialog.querySelectorAll('button,input,textarea,select')).map(c=>[c,c.disabled]);
      for(const [c] of controlState)c.disabled=true;
      try{
        await task();
        if(active()){dialog.close();message(success);await load();}
      }catch(e){if(active()&&e.name!=='AbortError'){warning.textContent=e.message;warning.hidden=false;}}
      finally{busy=false;for(const [c,disabled] of controlState)c.disabled=disabled;}
    }
    function transition(action,confirmation){
      if(!confirm(confirmation))return;
      perform(()=>request('/'+row.id+'/'+action,{method:'POST',data:{version:row.version},signal}),'Статус обновлён.');
    }
    form.addEventListener('submit',e=>{
      e.preventDefault();
      if(archived||busy)return;
      const translations={};
      for(const [locale,fields] of Object.entries(translationInputs))translations[locale]=Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,v.value]));
      const data={translations,imagePath:image.value||null,...Object.fromEntries(Object.entries(inputs).map(([k,v])=>[k,utcDate(v.value)])),...(row.id?{version:row.version}:{type:kind})};
      perform(()=>request(row.id?'/'+row.id:'',{method:row.id?'PATCH':'POST',data,signal}),row.id?'Изменения сохранены.':'Черновик создан.');
    });
    dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    signal?.addEventListener('abort',()=>{if(dialog.open)dialog.close();},{once:true});
    dialog.append(el('div',{class:'dialog-body'},heading,form));
    host.append(dialog);
    dialog.showModal();
  }
  load();
}

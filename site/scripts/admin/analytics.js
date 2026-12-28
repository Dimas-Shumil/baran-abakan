const format=n=>new Intl.NumberFormat('ru-RU').format(n);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const svg=(tag,attrs={},text)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));if(text!=null)n.textContent=text;return n;};
const shortDate=d=>d.slice(8,10)+'.'+d.slice(5,7);
const actual=r=>r.arrivedGuests+r.walkInGuests;

function metric(label,value,detail,accent=false){
  const card=el('article',null,'analytics-metric'+(accent?' analytics-metric-accent':''));
  card.append(el('span',label),el('strong',format(value)),el('small',detail));return card;
}
function chart(title,subtitle,rows,series){
  const panel=el('section',null,'panel analytics-chart');
  const header=el('div',null,'analytics-chart-heading');
  const headings=el('div');headings.append(el('h2',title),el('p',subtitle,'muted'));
  const legend=el('div',null,'analytics-legend');
  series.forEach(s=>{const item=el('span',null,'analytics-legend-item'),dot=el('i',null,'analytics-dot '+s.color);item.append(dot,document.createTextNode(s.label));legend.append(item);});
  header.append(headings,legend);panel.append(header);
  if(!rows.some(r=>series.some(s=>s.value(r)>0))){
    const empty=el('div',null,'analytics-empty');empty.append(el('strong','Пока нет данных'),el('p','Статистика появится после регистрации операций за этот период.'));panel.append(empty);return panel;
  }
  const W=720,H=245,L=48,R=17,T=14,B=35,plotW=W-L-R,plotH=H-T-B;
  const max=Math.max(1,...rows.flatMap(r=>series.map(s=>s.value(r))));
  const rough=max/4, magnitude=10**Math.floor(Math.log10(Math.max(1,rough)));
  const step=Math.max(1,Math.ceil(rough/magnitude)*magnitude),top=step*4;
  const x=i=>L+(rows.length===1?plotW/2:i/(rows.length-1)*plotW),y=v=>T+plotH-v/top*plotH;
  const graphic=svg('svg',{viewBox:'0 0 '+W+' '+H,role:'img','aria-label':title+'; точные значения в таблице ниже',class:'analytics-plot'});
  for(let i=0;i<=4;i++){
    const v=i*step,yy=y(v);graphic.append(svg('line',{x1:L,x2:W-R,y1:yy,y2:yy,class:'analytics-gridline'}),svg('text',{x:L-9,y:yy+4,'text-anchor':'end',class:'analytics-axis'},format(v)));
  }
  const labels=new Set([...Array.from({length:Math.min(7,rows.length)},(_,i)=>Math.round(i*(rows.length-1)/Math.max(1,Math.min(7,rows.length)-1)))]);
  for(const i of labels)graphic.append(svg('text',{x:x(i),y:H-11,'text-anchor':i===0?'start':i===rows.length-1?'end':'middle',class:'analytics-axis'},shortDate(rows[i].date)));
  for(const [index,s] of series.entries()){
    const points=rows.map((r,i)=>[x(i),y(s.value(r))]);
    const line=points.map(([xx,yy],i)=>(i?'L':'M')+xx+' '+yy).join(' ');
    if(index===0&&rows.length>1)graphic.append(svg('path',{d:line+' L'+x(rows.length-1)+' '+y(0)+' L'+x(0)+' '+y(0)+' Z',class:'analytics-area '+s.color}));
    graphic.append(svg('path',{d:line,class:'analytics-line '+s.color,fill:'none'}));
    points.forEach(([xx,yy],i)=>{const dot=svg('circle',{cx:xx,cy:yy,r:rows.length>30?2:3.5,class:'analytics-point '+s.color});dot.append(svg('title',{},shortDate(rows[i].date)+' · '+s.label+': '+format(s.value(rows[i]))));graphic.append(dot);});
  }
  const wrap=el('div',null,'analytics-chart-scroll');wrap.append(graphic);panel.append(wrap);return panel;
}
function dailyTable(rows){
  const details=el('details',null,'panel analytics-table');
  details.append(el('summary','Данные по дням'));
  const wrap=el('div',null,'table-wrap'),table=el('table'),thead=el('thead'),tr=el('tr');
  const columns=[['Дата',r=>shortDate(r.date)],['Заявки',r=>format(r.created)],['Подтверждены',r=>format(r.confirmed)],['Отменены',r=>format(r.cancelled)],['Ожидалось по броням',r=>format(r.expectedGuests)],['Фактически пришли',r=>format(actual(r))],['Из них без брони',r=>format(r.walkInGuests)]];
  for(const [label] of columns){const th=el('th',label);th.scope='col';tr.append(th);}
  thead.append(tr);table.append(thead);const body=el('tbody');
  for(const r of [...rows].reverse()){
    const row=el('tr');for(const [label,value] of columns){const cell=el('td',value(r));cell.dataset.label=label;row.append(cell);}body.append(row);
  }
  table.append(body);wrap.append(table);details.append(wrap);return details;
}
export function initAnalytics(main,signal){
  const root=main.querySelector('[data-analytics]');if(!root)return;
  const toolbar=el('div',null,'analytics-toolbar'),range=el('div',null,'analytics-periods'),stamp=el('p',null,'muted'),status=el('p','Загрузка аналитики…','muted'),content=el('div',null,'analytics-content');
  status.setAttribute('role','status');
  let selected='30',serial=0;
  const buttons=['7','30','90'].map(days=>{
    const button=el('button',days+' дней','analytics-period');button.type='button';
    button.addEventListener('click',()=>{selected=days;load();},{signal});range.append(button);return [days,button];
  });
  const refresh=el('button','Обновить','btn');refresh.type='button';refresh.addEventListener('click',()=>load(),{signal});
  toolbar.append(range,refresh,stamp);root.replaceChildren(toolbar,status,content);
  function render(data){
    const t=data.totals,metrics=el('div',null,'analytics-metrics');
    metrics.append(metric('Бронирования',t.created,'Заявки, созданные за период',true),metric('Подтверждены',t.confirmed,t.created?Math.round(t.confirmed/t.created*100)+'% от заявок':'За выбранный период'),metric('Гостей по броням',t.expectedGuests,'Ожидалось по подтверждённым заявкам'),metric('Фактически посетили',actual(t),format(t.walkInGuests)+' без предварительной брони',true));
    const bookings=chart('Динамика бронирований','По дате создания заявки · текущий статус',data.series,[{label:'Все заявки',color:'green',value:r=>r.created},{label:'Подтверждены',color:'gold',value:r=>r.confirmed},{label:'Отменены',color:'red',value:r=>r.cancelled}]);
    const visits=chart('Динамика посещаемости ресторана','По календарной дате визита · гости, человек',data.series,[{label:'Фактически пришли',color:'green',value:actual},{label:'Ожидалось по броням',color:'gold',value:r=>r.expectedGuests},{label:'Без брони',color:'blue',value:r=>r.walkInGuests}]);
    const notes=el('p','Фактические визиты учитываются только после отметки «Гости пришли» или регистрации занятости без брони. История до внедрения учёта не восстанавливается. Текущий день может быть неполным.','analytics-note');
    content.replaceChildren(metrics,bookings,visits,notes,dailyTable(data.series));
    stamp.textContent=shortDate(data.period.from)+' — '+shortDate(data.period.to)+' · '+data.period.to.slice(0,4)+' · Абакан';
  }
  async function load(){
    const n=++serial;
    buttons.forEach(([days,b])=>b.setAttribute('aria-pressed',String(days===selected)));
    refresh.disabled=true;status.textContent='Загрузка аналитики…';stamp.textContent='';content.replaceChildren();
    try{
      const response=await fetch('/api/v1/admin/analytics?days='+selected,{signal,cache:'no-store'});
      if(signal.aborted||n!==serial)return;
      if(response.status===401){location.assign('/admin/login');return;}
      if(!response.ok)throw new Error('Не удалось загрузить аналитику. Повторите попытку.');
      const {data}=await response.json();if(signal.aborted||n!==serial)return;
      render(data);status.textContent='';
    }catch(error){if(!signal.aborted&&n===serial)status.textContent=error.message==='Failed to fetch'?'Нет соединения. Повторите попытку.':error.message;}
    finally{if(n===serial&&!signal.aborted)refresh.disabled=false;}
  }
  load();
}

'use strict';

const DAY=86400000, OFFSET=7*3600000;
const dayKey=date=>new Date(date.getTime()+OFFSET).toISOString().slice(0,10);
function period(query,now=new Date()){
  if(!query||Object.keys(query).some(k=>k!=='days')||!['7','30','90'].includes(query.days??'30')){
    const error=new Error('Выберите период: 7, 30 или 90 дней.');error.status=400;throw error;
  }
  const days=Number(query.days??30),today=dayKey(now);
  const last=new Date(today+'T00:00:00+07:00'),start=new Date(last.getTime()-(days-1)*DAY),end=new Date(last.getTime()+DAY);
  return {days,start,end,today};
}
const fields=['created','confirmed','cancelled','pending','expectedGuests','arrivedGuests','walkInGuests','visits'];
function assemble(range,rows){
  const series=Array.from({length:range.days},(_,i)=>({date:dayKey(new Date(range.start.getTime()+i*DAY)),...Object.fromEntries(fields.map(k=>[k,0]))}));
  const map=new Map(series.map(x=>[x.date,x]));
  for(const row of rows){
    const target=map.get(row.day);if(!target)continue;
    for(const k of fields)target[k]+=Number(row[k]??0);
  }
  const totals=Object.fromEntries(fields.map(k=>[k,series.reduce((acc,row)=>acc+row[k],0)]));
  return {period:{days:range.days,from:series[0].date,to:range.today,timezone:'Asia/Krasnoyarsk'},totals,series};
}
async function getAnalytics(client,query,now=new Date()){
  const range=period(query,now),{start,end}=range;
  // Один снимок данных, агрегаты без контактов; даты календарные по Абакану.
  const rows=await client.$queryRaw`
    SELECT to_char("createdAt" AT TIME ZONE 'Asia/Krasnoyarsk','YYYY-MM-DD') AS day,
      count(*) AS created,
      count(*) FILTER (WHERE status='CONFIRMED') AS confirmed,
      count(*) FILTER (WHERE status='CANCELLED') AS cancelled,
      count(*) FILTER (WHERE status='NEW') AS pending,
      0::bigint AS "expectedGuests",0::bigint AS "arrivedGuests",0::bigint AS "walkInGuests",0::bigint AS visits
      FROM "Booking" WHERE "createdAt">=${start} AND "createdAt"<${end} GROUP BY 1
    UNION ALL
    SELECT to_char("startsAt" AT TIME ZONE 'Asia/Krasnoyarsk','YYYY-MM-DD'),0,0,0,0,
      sum("guestCount"),0,0,0
      FROM "Booking" WHERE status='CONFIRMED' AND "startsAt">=${start} AND "startsAt"<${end} GROUP BY 1
    UNION ALL
    SELECT to_char("arrivedAt" AT TIME ZONE 'Asia/Krasnoyarsk','YYYY-MM-DD'),0,0,0,0,0,
      sum("actualGuestCount") FILTER (WHERE type='RESERVATION'),
      sum("actualGuestCount") FILTER (WHERE type='OCCUPIED'),count(*)
      FROM "TableOccupancy" WHERE "arrivedAt">=${start} AND "arrivedAt"<${end} GROUP BY 1
  `;
  return assemble(range,rows);
}
module.exports={period,assemble,getAnalytics};

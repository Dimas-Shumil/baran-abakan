'use strict';

const types = Object.freeze({events:'EVENT',promotions:'PROMOTION',news:'NEWS'});
const statuses = ['DRAFT','PUBLISHED','ARCHIVED'];
const locales = ['RU','EN'];
const images = Object.freeze([
  ['event-grill.webp','Вечер у мангала'],['event-dinner.webp','Гастроужин'],
  ['event-music.webp','Музыкальный вечер'],['restaurant-holiday.webp','Праздник'],
  ['restaurant-about.webp','Интерьер'],['restaurant-hall.webp','Зал'],
  ['menu-kitchen.webp','Гастрономия'],['about-table.webp','Сервировка']
].map(([file,label])=>Object.freeze({path:'/site/img/'+file,label})));
const dates = ['publishedAt','visibleFrom','visibleUntil','eventStartsAt'];
const include = {translations:{orderBy:{locale:'desc'}}};
class PublicationError extends Error {
  constructor(status,code,message){super(message);this.status=status;this.code=code;}
}
const invalid = message=>{throw new PublicationError(400,'INVALID_PUBLICATION',message);};
const missing = ()=>{throw new PublicationError(404,'NOT_FOUND','Публикация не найдена.');};
const conflict = message=>{throw new PublicationError(409,'PUBLICATION_CONFLICT',message);};
const object = value=>value!==null && typeof value==='object' && !Array.isArray(value);
function keys(value,allowed){
  if(!object(value)||Object.keys(value).some(k=>!allowed.includes(k)))invalid('Недопустимые поля запроса.');
}
function uuid(id){
  if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))invalid('Некорректный ID.');
  return id.toLowerCase();
}
function revision(value){
  if(!Number.isInteger(value)||value<1||value>=2147483647)invalid('Некорректная версия записи.');
  return value;
}
function string(value,max){
  if(typeof value!=='string'||value.includes('\0')||Array.from(value).length>max)invalid('Некорректный текст или превышена длина.');
  return value.trim();
}
function date(value){
  if(value===null)return null;
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value))invalid('Дата должна быть в UTC (ISO 8601).');
  const result=new Date(value);
  if(!Number.isFinite(result.getTime())||result.toISOString()!==(value.length===20?value.slice(0,-1)+'.000Z':value)||result.getUTCFullYear()<2000||result.getUTCFullYear()>2100)invalid('Некорректная дата.');
  return result;
}
function translation(value,locale){
  keys(value,['title','description','slug']);
  const title=string(value.title??'',150),description=string(value.description??'',5000);
  let slug=value.slug===null||value.slug===undefined?'':string(value.slug,120);
  if(slug&&!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))invalid('Slug: латиница, цифры и дефисы.');
  return {locale,title,description,slug:slug||null};
}
function content(input,{create=false}={}){
  keys(input,[...dates,'imagePath','translations',...(create?['type']:['version'])]);
  if(create&&!Object.values(types).includes(input.type))invalid('Некорректный тип публикации.');
  if(!create)revision(input.version);
  const fields={};
  for(const key of dates)if(Object.hasOwn(input,key))fields[key]=date(input[key]);
  if(Object.hasOwn(input,'imagePath')){
    if(input.imagePath!==null&&!images.some(i=>i.path===input.imagePath))invalid('Выберите изображение из списка.');
    fields.imagePath=input.imagePath;
  }
  let translations;
  if(Object.hasOwn(input,'translations')){
    keys(input.translations,locales);
    translations=locales.filter(l=>Object.hasOwn(input.translations,l)).map(l=>translation(input.translations[l],l));
    if(!translations.length)invalid('Не указаны переводы.');
  }
  return {fields,translations};
}
function validateState(row,translations,{publishing=false,now=new Date()}={}){
  const {publishedAt:p,visibleFrom:f,visibleUntil:u,eventStartsAt:e,type,status}=row;
  if(u&&((f&&f>=u)||(p&&p>=u)))invalid('Окончание актуальности должно быть позже начала и публикации.');
  if(type!=='EVENT'&&e)invalid('Начало мероприятия допустимо только для афиши.');
  if(e&&((p&&p>e)||(f&&f>e)))invalid('Мероприятие не может начаться раньше публикации или начала актуальности.');
  if(status==='PUBLISHED'){
    if(!p||type==='EVENT'&&!e)invalid('Заполните дату публикации и начало мероприятия для афиши.');
    if(locales.some(l=>!translations.some(t=>t.locale===l&&t.title&&t.description&&t.slug)))invalid('Для публикации заполните заголовок, описание и slug на RU и EN.');
    if(publishing&&((u&&u<=now)||(e&&e<now)))invalid('Нельзя публиковать истекший материал или прошедшее мероприятие.');
  }
}
function mergeTranslations(old,updates=[]){
  return locales.map(locale=>updates.find(t=>t.locale===locale)||old.find(t=>t.locale===locale)||{locale,title:'',description:'',slug:null});
}
function adminQuery(query){
  keys(query,['type','status','page','limit']);
  const where={};
  if(query.type!==undefined){if(!Object.values(types).includes(query.type))invalid('Некорректный тип.');where.type=query.type;}
  if(query.status!==undefined){if(!statuses.includes(query.status))invalid('Некорректный статус.');where.status=query.status;}
  return {...pagination(query),where};
}
function pagination(query){
  function number(value,def,max){
    if(value===undefined)return def;
    if(typeof value!=='string'||!/^\d+$/.test(value)||+value<1||+value>max)invalid('Некорректная пагинация.');
    return +value;
  }
  const page=number(query.page,1,10000),limit=number(query.limit,20,100);
  return {page,limit,skip:(page-1)*limit};
}
function publicQuery(query,nearest=false){
  keys(query,nearest?['locale']:['locale','page','limit']);
  const locale=typeof query.locale==='string'?query.locale.toUpperCase():query.locale??'RU';
  if(!locales.includes(locale))invalid('Некорректный язык.');
  return {locale,...pagination(query)};
}
function visibleWhere(now,type){
  return {status:'PUBLISHED',publishedAt:{lte:now},...(type?{type}:{}),AND:[
    {OR:[{visibleFrom:null},{visibleFrom:{lte:now}}]},
    {OR:[{visibleUntil:null},{visibleUntil:{gt:now}}]},
    {OR:[{type:{not:'EVENT'}},{eventStartsAt:{gte:now}}]}
  ]};
}
function publicRecord(row,locale){
  const t=row.translations.find(t=>t.locale===locale);
  if(!t||!t.title||!t.description||!t.slug)return null;
  return {id:row.id,type:row.type,locale,title:t.title,description:t.description,slug:t.slug,
    publishedAt:row.publishedAt,visibleFrom:row.visibleFrom,visibleUntil:row.visibleUntil,
    eventStartsAt:row.eventStartsAt,imagePath:row.imagePath};
}
const audit=(tx,employeeId,action,id)=>tx.adminAuditEvent.create({data:{employeeId,action,objectType:'PUBLICATION',objectId:id}});
function mapError(error){
  if(error?.code==='P2002')conflict('Slug уже используется для этого языка и раздела.');
  if(error?.code==='P2034')conflict('Запись изменяется другим сотрудником. Обновите список.');
  throw error;
}
function createPublicationService(client){
  async function get(id){
    const row=await client.publication.findUnique({where:{id:uuid(id)},include});
    if(!row)missing();return row;
  }
  async function list(query){
    const {where,page,limit,skip}=adminQuery(query);
    const [data,total]=await Promise.all([
      client.publication.findMany({where,include,orderBy:[{createdAt:'desc'},{id:'desc'}],skip,take:limit}),
      client.publication.count({where})
    ]);
    return {data,meta:{page,limit,total}};
  }
  async function create(input,employeeId){
    const {fields,translations}=content(input,{create:true});
    const rows=mergeTranslations([],translations);
    validateState({...fields,type:input.type,status:'DRAFT'},rows);
    try{return await client.$transaction(async tx=>{
      const row=await tx.publication.create({data:{...fields,type:input.type,translations:{create:rows}},include});
      await audit(tx,employeeId,'PUBLICATION_CREATED',row.id);return row;
    });}catch(e){mapError(e);}
  }
  async function mutate(id,input,employeeId,operation){
    id=uuid(id);
    if(operation!=='edit')keys(input,['version']);
    const version=revision(input?.version);
    const change=operation==='edit'?content(input):{fields:{}};
    try{return await client.$transaction(async tx=>{
      const old=await tx.publication.findUnique({where:{id},include});
      if(!old)missing();
      if(old.version!==version)conflict('Запись уже изменена. Обновите список.');
      const fields={...change.fields};
      if(operation==='edit'&&old.status==='ARCHIVED')conflict('Сначала восстановите запись из архива.');
      if(operation==='publish'){
        if(old.status!=='DRAFT')conflict('Опубликовать можно только черновик.');
        fields.status='PUBLISHED';fields.publishedAt=old.publishedAt??new Date();
      }else if(operation==='archive'){
        if(old.status==='ARCHIVED')conflict('Запись уже в архиве.');
        fields.status='ARCHIVED';
      }else if(operation==='restore'){
        if(old.status!=='ARCHIVED')conflict('Восстановить можно только архивную запись.');
        fields.status='DRAFT';fields.publishedAt=null;
      }
      const rows=mergeTranslations(old.translations,change.translations);
      validateState({...old,...fields},rows,{publishing:operation==='publish'});
      const result=await tx.publication.updateMany({where:{id,version},data:{...fields,version:{increment:1}}});
      if(result.count!==1)conflict('Запись уже изменена. Обновите список.');
      for(const row of change.translations??[]){
        const {locale,...data}=row;
        await tx.publicationTranslation.upsert({where:{publicationId_locale:{publicationId:id,locale}},
          create:{publicationId:id,type:old.type,locale,...data},update:data});
      }
      await audit(tx,employeeId,({edit:'PUBLICATION_UPDATED',publish:'PUBLICATION_PUBLISHED',archive:'PUBLICATION_ARCHIVED',restore:'PUBLICATION_RESTORED'})[operation],id);
      return tx.publication.findUnique({where:{id},include});
    });}catch(e){mapError(e);}
  }
  async function remove(id,input,employeeId){
    id=uuid(id);
    keys(input,['version']);
    const version=revision(input.version);
    try{return await client.$transaction(async tx=>{
      const old=await tx.publication.findUnique({where:{id},select:{version:true}});
      if(!old)missing();
      if(old.version!==version)conflict('Запись уже изменена. Обновите список.');
      const result=await tx.publication.deleteMany({where:{id,version}});
      if(result.count!==1)conflict('Запись уже изменена. Обновите список.');
      // Переводы удаляются каскадно. Общие изображения сохраняются.
      await audit(tx,employeeId,'PUBLICATION_DELETED',id);
      return {id};
    });}catch(e){mapError(e);}
  }
  async function publicList(type,query,now=new Date(),nearest=false){
    const {locale,page,limit,skip}=publicQuery(query,nearest);
    const where={...visibleWhere(now,type),translations:{some:{locale,slug:{not:null},title:{not:''},description:{not:''}}}};
    const orderBy=type==='EVENT'?[{eventStartsAt:'asc'},{id:'asc'}]:[{publishedAt:'desc'},{id:'desc'}];
    const args={where,include,orderBy};
    if(nearest){const row=await client.publication.findFirst(args);return {data:row?publicRecord(row,locale):null};}
    const [rows,total]=await Promise.all([client.publication.findMany({...args,skip,take:limit}),client.publication.count({where})]);
    return {data:rows.map(r=>publicRecord(r,locale)).filter(Boolean),meta:{page,limit,total}};
  }
  async function publicGet(id,query,now=new Date()){
    const {locale}=publicQuery(query,true);
    const row=await client.publication.findFirst({where:{id:uuid(id),...visibleWhere(now)},include});
    const data=row&&publicRecord(row,locale);if(!data)missing();return {data};
  }
  async function publicBySlug(type,slug,locale,now=new Date()){
    if(!Object.values(types).includes(type)||!locales.includes(locale)||typeof slug!=='string'||
      slug.length>120||! /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))missing();
    const row=await client.publication.findFirst({where:{...visibleWhere(now,type),
      translations:{some:{locale,slug,title:{not:''},description:{not:''}}}},include});
    const data=row&&publicRecord(row,locale);
    if(!data)missing();
    const alternate=publicRecord(row,locale==='RU'?'EN':'RU');
    return {data,alternate};
  }
  return {get,list,create,mutate,remove,publicList,publicGet,publicBySlug};
}
module.exports={types,images,PublicationError,createPublicationService,content,validateState,visibleWhere,publicRecord,adminQuery,publicQuery,date,mergeTranslations};

'use strict';
const express=require('express');
const {BookingConfigError,createBookingFoundation}=require('../services/booking-foundation');
const {requirePermission,csrf}=require('../middleware/admin-auth');
const {methodNotAllowed}=require('../middleware/errors');
function wrap(handler){
  return async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    try{await handler(req,res);}catch(e){
      if(e instanceof BookingConfigError)return res.status(e.status).json({error:{code:e.code,message:e.message,requestId:req.requestId}});
      if(e?.code==='P2034')return res.status(409).json({error:{code:'BOOKING_CONFIG_CONFLICT',message:'Настройки изменились. Обновите страницу.'}});
      if(['P1001','P1002','P1017','P2021','P2022','P2024','P2028'].includes(e?.code))return res.status(503).json({error:{code:'BOOKING_UNAVAILABLE',message:'Доступность временно недоступна.'}});
      next(e);
    }
  };
}
const json=(req,res,next)=>req.is('application/json')?next():res.status(400).json({error:{code:'INVALID_CONTENT_TYPE',message:'Expected application/json'}});
function mountAdminBooking(router,client,authenticate){
  const service=createBookingFoundation(client);
  const base='/api/v1/admin/booking';
  router.use(base,authenticate);
  const write=[requirePermission('settings'),csrf,json,express.json({limit:'80kb',strict:true})];
  router.get(base+'/settings',requirePermission('settings'),wrap(async(req,res)=>res.json({data:await service.getSettings()})));
  router.patch(base+'/settings',...write,wrap(async(req,res)=>res.json({data:await service.updateSettings(req.body,req.employee.id)})));
  router.get(base+'/halls',requirePermission('halls'),wrap(async(req,res)=>res.json({data:{...await service.getHalls(),canManage:req.employee.role!=='ADMIN'}})));
  router.patch(base+'/halls',...write,wrap(async(req,res)=>res.json({data:await service.updateHalls(req.body,req.employee.id)})));
  router.get(base+'/availability',requirePermission('halls'),wrap(async(req,res)=>res.json({data:await service.availability(req.query,{staff:true})})));
  for(const path of ['/settings','/halls','/availability'])router.all(base+path,methodNotAllowed);
}
function publicBookingRoutes(client,{acceptingBookings=false}={}){
  const router=express.Router({caseSensitive:true,strict:true});
  const route='/api/v1/booking/availability';
  router.get(route,wrap(async(req,res)=>{
    if(!client)throw new BookingConfigError(503,'BOOKING_UNAVAILABLE','Доступность временно недоступна.');
    res.json({data:await createBookingFoundation(client,{acceptingBookings}).availability(req.query)});
  }));
  router.all(route,methodNotAllowed);
  return router;
}
module.exports={mountAdminBooking,publicBookingRoutes};

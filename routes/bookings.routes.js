'use strict';
const express=require('express');
const {BookingError,parseBooking,createBookingService}=require('../services/bookings');
function bookingRoutes(database,config={}) {
  const router=express.Router({caseSensitive:true,strict:true});
  const path='/api/v1/bookings';
  const service=database?.client&&config.secret?createBookingService(database.client,config.secret):null;
  const statusPath=path+'/:id/status';
  const fail=(req,res,status,code,message)=>res.status(status).json({error:{code,message,requestId:req.requestId}});
  router.use(path,(req,res,next)=>{res.set('Cache-Control','no-store');next();});
  router.post(path,async(req,res,next)=>{
    if(!config.enabled||!service||!await database.ready())return fail(req,res,503,'BOOKING_UNAVAILABLE','Приём заявок временно недоступен.');
    if(['cross-site','same-site'].includes(req.get('sec-fetch-site')))return fail(req,res,403,'FORBIDDEN','Forbidden');
    try{await service.takeIp(req.ip);next();}catch(e){next(e);}
  },(req,res,next)=>req.is('application/json')?next():fail(req,res,400,'INVALID_CONTENT_TYPE','Expected application/json'),
  express.json({limit:'4kb',strict:true}),async(req,res,next)=>{
    try{
      const data=await service.create(parseBooking(req.body,req.get('Idempotency-Key')));
      res.status(data.replayed?200:201).json({data:data.data});
    }catch(e){next(e);}
  });
  router.get(statusPath,async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(!service)return fail(req,res,503,'BOOKING_UNAVAILABLE','Статус временно недоступен.');
    if(['cross-site','same-site'].includes(req.get('sec-fetch-site')))return fail(req,res,403,'FORBIDDEN','Forbidden');
    try{
      const token=/^Bearer ([a-f0-9]{64})$/.exec(req.get('authorization')||'')?.[1];
      res.json({data:await service.status(req.params.id,token)});
    }catch(error){next(error);}
  });
  router.all(statusPath,(req,res)=>{res.set('Allow','GET, HEAD');return fail(req,res,405,'METHOD_NOT_ALLOWED','Method not allowed');});
  router.all(path,(req,res)=>{res.set('Allow','POST');return fail(req,res,405,'METHOD_NOT_ALLOWED','Method not allowed');});
  router.use((err,req,res,next)=>{
    if(req.path!==path&&!/^\/api\/v1\/bookings\/[^/]+\/status$/.test(req.path))return next(err);
    if(err instanceof BookingError){
      if(err.retryAfter)res.set('Retry-After',String(err.retryAfter));
      return fail(req,res,err.status,err.code,err.message);
    }
    if(['P1001','P1002','P1017','P2021','P2022','P2024','P2028'].includes(err?.code))
      return fail(req,res,503,'BOOKING_UNAVAILABLE','Приём заявок временно недоступен.');
    next(err);
  });
  return router;
}
module.exports={bookingRoutes};

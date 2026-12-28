'use strict';
const express=require('express');
const {requirePermission,canAccess,csrf}=require('../middleware/admin-auth');
const {BookingError}=require('../services/bookings');
const {BookingConfigError}=require('../services/booking-foundation');
const {createBookingManagement}=require('../services/booking-management');
function mountBookingManagement(router,client,authenticate){
  const service=createBookingManagement(client),base='/api/v1/admin';
  const permission=[authenticate,requirePermission('bookings')];
  const body=(req,res,next)=>req.is('application/json')?next():res.status(400).json({error:{code:'INVALID_CONTENT_TYPE',message:'Expected application/json'}});
  const handle=(fn,status=200)=>async(req,res,next)=>{
    res.set('Cache-Control','no-store');
    try{res.status(status).json({data:await fn(req)});}
    catch(e){
      if(e instanceof BookingError||e instanceof BookingConfigError)return res.status(e.status).json({error:{code:e.code,message:e.message,requestId:req.requestId}});
      if(['P1001','P1002','P1017','P2021','P2022','P2024','P2028'].includes(e?.code))return res.status(503).json({error:{code:'BOOKING_UNAVAILABLE',message:'Бронирования временно недоступны.'}});
      next(e);
    }
  };
  const get=(path,fn)=>router.get(base+path,...permission,handle(fn));
  const post=(path,fn,status)=>router.post(base+path,...permission,csrf,body,express.json({limit:'4kb',strict:true}),handle(fn,status));
  get('/bookings',r=>service.list(r.query,canAccess(r.employee.role,'bookingArchive')));
  get('/bookings/:id',r=>service.detail(r.params.id,canAccess(r.employee.role,'bookingArchive')));
  get('/bookings/:id/available-tables',r=>service.available(r.params.id,r.query));
  get('/booking/available-tables',r=>service.available(null,r.query));
  post('/bookings',r=>service.create(r.body,r.employee.id),201);
  router.post(base+'/bookings/:id/archive',...permission,requirePermission('bookingArchive'),csrf,body,express.json({limit:'4kb',strict:true}),handle(r=>service.archive(r.params.id,r.body,r.employee.id)));
  post('/bookings/:id/confirm',r=>service.confirm(r.params.id,r.body,r.employee.id));
  post('/bookings/:id/cancel',r=>service.cancel(r.params.id,r.body,r.employee.id));
  post('/bookings/:id/arrival',r=>service.arrival(r.params.id,r.body,r.employee.id));
  post('/bookings/:id/release',r=>service.release(r.params.id,r.body,r.employee.id,true));
  get('/booking/occupancies',r=>service.occupancies(r.query));
  post('/booking/occupancies',r=>service.occupy(r.body,r.employee.id),201);
  post('/booking/occupancies/:id/release',r=>service.release(r.params.id,r.body,r.employee.id));
}
module.exports={mountBookingManagement};

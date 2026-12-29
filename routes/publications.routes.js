'use strict';

const express=require('express');
const {types,images,PublicationError,createPublicationService}=require('../services/publications');
const {requirePermission,csrf}=require('../middleware/admin-auth');

function wrap(handler){
  return async(req,res,next)=>{
    res.setHeader('Cache-Control','no-store');
    try{await handler(req,res);}catch(e){
      if(e instanceof PublicationError)return res.status(e.status).json({error:{code:e.code,message:e.message,requestId:req.requestId}});
      if(['P1001','P1002','P1017','P2021','P2024','P2028'].includes(e?.code))
        return res.status(503).json({error:{code:'CONTENT_UNAVAILABLE',message:'Контент временно недоступен.',requestId:req.requestId}});
      next(e);
    }
  };
}
function methodGuard(methods){
  return (req,res)=>{
    res.setHeader('Allow',methods);
    res.status(405).json({error:{code:'METHOD_NOT_ALLOWED',message:'Method not allowed',requestId:req.requestId}});
  };
}
function json(req,res,next){
  if(!req.is('application/json'))return res.status(400).json({error:{code:'INVALID_CONTENT_TYPE',message:'Expected application/json',requestId:req.requestId}});
  next();
}
function mountAdminPublications(router,client,authenticate){
  const prefix='/api/v1/admin/publications',service=createPublicationService(client);
  // Все три типа имеют одинаковые права. Защита действует и при прямом вызове API.
  const access=[authenticate,requirePermission('events')];
  const body=[csrf,json,express.json({limit:'80kb',strict:true})];
  router.use(prefix,...access);
  router.get(prefix,wrap(async(req,res)=>res.json(await service.list(req.query))));
  router.post(prefix,...body,wrap(async(req,res)=>res.status(201).json({data:await service.create(req.body,req.employee.id)})));
  router.all(prefix,methodGuard('GET, HEAD, POST'));
  router.get(prefix+'/images',wrap(async(req,res)=>res.json({data:images})));
  router.all(prefix+'/images',methodGuard('GET, HEAD'));
  router.get(prefix+'/:id',wrap(async(req,res)=>res.json({data:await service.get(req.params.id)})));
  router.patch(prefix+'/:id',...body,wrap(async(req,res)=>res.json({data:await service.mutate(req.params.id,req.body,req.employee.id,'edit')})));
  router.delete(prefix+'/:id',...body,wrap(async(req,res)=>res.json({data:await service.remove(req.params.id,req.body,req.employee.id)})));
  router.all(prefix+'/:id',methodGuard('GET, HEAD, PATCH, DELETE'));
  for(const action of ['publish','archive','restore']){
    const url=prefix+'/:id/'+action;
    router.post(url,...body,wrap(async(req,res)=>res.json({data:await service.mutate(req.params.id,req.body,req.employee.id,action)})));
    router.all(url,methodGuard('POST'));
  }
}
function publicPublicationRoutes(client){
  const router=express.Router({caseSensitive:true,strict:true});
  const service=client?createPublicationService(client):null;
  const read=handler=>wrap(async(req,res)=>{
    if(!service)throw new PublicationError(503,'CONTENT_UNAVAILABLE','Контент временно недоступен.');
    await handler(req,res);
  });
  const base='/api/v1/';
  for(const [page,type] of Object.entries(types)){
    router.get(base+page,read(async(req,res)=>res.json(await service.publicList(type,req.query))));
    router.all(base+page,methodGuard('GET, HEAD'));
  }
  router.get(base+'events/nearest',read(async(req,res)=>res.json(await service.publicList('EVENT',req.query,new Date(),true))));
  router.all(base+'events/nearest',methodGuard('GET, HEAD'));
  router.get(base+'publications/:id',read(async(req,res)=>res.json(await service.publicGet(req.params.id,req.query))));
  router.all(base+'publications/:id',methodGuard('GET, HEAD'));
  return router;
}
module.exports={mountAdminPublications,publicPublicationRoutes};

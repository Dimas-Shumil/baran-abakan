'use strict';

const express = require('express');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { createPublicationService, PublicationError, types } = require('../services/publications');
const { renderGrid, renderCatalog, detail } = require('../services/public-content-views');
const { methodNotAllowed, notFound } = require('../middleware/errors');

function publicContentRoutes(root,client){
  const router=express.Router({caseSensitive:true,strict:true});
  const service=createPublicationService(client);
  const load=(locale,file)=>readFile(path.join(root,'public',locale==='EN'?'en':'',file+'.html'),'utf8');
  function send(res,html,status=200){
    return res.status(status).set('Cache-Control','no-store').type('html').send(html);
  }
  for(const locale of ['RU','EN']){
    const prefix=locale==='EN'?'/en':'';
    router.get(prefix+'/',async(req,res)=>{
      const html=(await load(locale,'index')).replace('data-booking>', 'data-booking data-booking-mode="live">');
      try{
        const {data}=await service.publicList(undefined,{locale,limit:'3'});
        return send(res,renderGrid(html,data,locale));
      }catch{
        // Остальная главная продолжает работать, даже если база временно недоступна.
        return send(res,renderGrid(html,[],locale,true));
      }
    });
    router.all(prefix+'/',methodNotAllowed);
    for(const [page,type] of Object.entries(types)){
      const url=prefix+'/'+page;
      router.get(url,async(req,res)=>{
        const html=await load(locale,page);
        const filter=page==='events'?(req.query.type==='events'?'EVENT':undefined):type;
        if(req.query.type!==undefined&&(page!=='events'||req.query.type!=='events'))return res.sendStatus(400);
        const number=req.query.page??'1';
        if(typeof number!=='string'||!/^\d+$/.test(number)||Number(number)<1||Number(number)>10000)return res.sendStatus(400);
        try{
          const result=await service.publicList(filter,{locale,page:number,limit:'12'});
          return send(res,renderCatalog(html,result,locale,filter));
        }catch{
          return send(res,renderCatalog(html,{data:[],meta:{page:1,limit:12,total:0}},locale,filter,true),503);
        }
      });
      router.all(url,methodNotAllowed);
      router.get(url+'/:slug',async(req,res)=>{
        try{
          const {data,alternate}=await service.publicBySlug(type,req.params.slug,locale);
          return send(res,detail(data,alternate));
        }catch(error){
          if(error instanceof PublicationError&&error.status===404)return notFound(req,res);
          return res.set('Cache-Control','no-store').sendStatus(503);
        }
      });
      router.all(url+'/:slug',methodNotAllowed);
    }
  }
  return router;
}

module.exports={publicContentRoutes};

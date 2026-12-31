'use strict';
const express = require('express');
const { mountAnalytics } = require('./analytics.routes');
const { mountBookingManagement } = require('./booking-management.routes');
const { mountAdminBooking } = require('./booking-foundation.routes');
const { mountAdminPublications } = require('./publications.routes');
const { adminPages } = require('../services/admin-preview');
const { createSession } = require('../services/admin-session');
const { verifyPassword, normalizeUsername } = require('../services/passwords');
const { canAccess, token, hasValidCsrf, csrf, sessionCall, readEmployee } = require('../middleware/admin-auth');
const {makePersistentThrottle}=require('../services/admin-login-throttle');
const { loginView, shellView, csrfErrorView, loginStatusView } = require('../services/admin-auth-views');

function adminAuthRoutes(root,config,client) {
  const router = express.Router({caseSensitive:true,strict:true});
  const auth = config.auth, origin = new URL(auth.origin);
  const sessions = createSession(client,auth), throttle = makePersistentThrottle(client,auth.secret);
  let activeChecks=0, activeIpChecks=0;
  const loginUrl = '/api/v1/admin/auth/login', logoutUrl = '/api/v1/admin/auth/logout';
  function guard(req,res,next) {
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Robots-Tag','noindex, nofollow');
    // Браузер заменяет Origin на null при обычном POST формы с no-referrer.
    // На админских страницах разрешаем Referer только в пределах того же origin.
    res.setHeader('Referrer-Policy','same-origin');
    if(req.get('host')?.toLowerCase() !== origin.host || (auth.secure && !req.secure)) return res.status(403).send('Forbidden');
    next();
  }
  router.use(['/admin','/api/v1/admin'],guard);
  const api = (req,res,status,code,message) => res.status(status).json({error:{code,message}});
  const getToken = req => {
    if(!req.session.csrf) { req.session.csrf=token(); req.session.issuedAt=Date.now(); }
    return req.session.csrf;
  };
  async function status(req,res,status,code,message,retryAfter) {
    if(retryAfter)res.setHeader('Retry-After',String(retryAfter));
    if(req.path.startsWith('/api/') && !req.is('application/x-www-form-urlencoded'))return api(req,res,status,code,message);
    return res.status(status).type('html').send(await loginStatusView(root,message));
  }
  const busy=(req,res)=>status(req,res,503,'AUTH_UNAVAILABLE','Вход временно недоступен. Попробуйте позже.',5);
  const blocked=(req,res,retryAfter)=>status(req,res,429,'RATE_LIMITED',
    'Превышено количество попыток входа. Повторите попытку через '+Math.ceil(retryAfter/60)+' мин.',retryAfter);
  // Считаем POST до разбора тела и CSRF, независимо от cookie и логина.
  router.post(loginUrl,async(req,res,next)=>{
    if(activeIpChecks>=32)return busy(req,res);
    activeIpChecks++;
    try {
      const result=await throttle.takeIp(req.ip);
      if(!result.allowed)return blocked(req,res,result.retryAfter);
    } catch { return busy(req,res); }
    finally { activeIpChecks--; }
    next();
  });
  router.use(['/admin','/api/v1/admin'],sessions.middleware);
  async function limitIssuance(req,res,next) {
    if(req.session.csrf)return next();
    if(activeIpChecks>=32)return busy(req,res);
    activeIpChecks++;
    try {
      const result=await throttle.takeIssuance(req.ip);
      if(!result.allowed)return blocked(req,res,result.retryAfter);
    } catch {return busy(req,res);}
    finally {activeIpChecks--;}
    next();
  }
  const lookup = async (req,res,next) => {
    req.employee=await readEmployee(req,client);
    next();
  };
  const authenticate = async (req,res,next) => {
    req.employee=await readEmployee(req,client);
    if(!req.employee)return api(req,res,401,'UNAUTHORIZED','Unauthorized');
    next();
  };
  async function formCsrf(req,res,next) {
    // Для браузерной формы возвращаем HTML, но не принимаем неверный токен или Origin.
    // В ответ на отклоненный запрос никогда не раскрываем токен сессии.
    if(req.is('application/x-www-form-urlencoded') && !hasValidCsrf(req)) {
      return res.status(403).type('html').send(await csrfErrorView(root));
    }
    return csrf(req,res,next);
  }
  const body = [express.urlencoded({extended:false,limit:'4kb',parameterLimit:5}),express.json({limit:'4kb',strict:true})];
  const audit = (action,employeeId=null)=>client.adminAuditEvent.create({data:{action,employeeId}});
  router.get('/site/css/admin/admin.css',guard,(req,res)=>res.sendFile('site/css/admin/admin.css',{root,dotfiles:'deny'}));
  // Публичный скрипт только для локального переключения видимости пароля, без доступа к сессии.
  router.get('/site/scripts/admin/auth-login.js',guard,(req,res)=>res.sendFile('site/scripts/admin/auth-login.js',{root,dotfiles:'deny'}));
  router.get('/site/scripts/admin/auth-shell.js',guard,sessions.middleware,authenticate,(req,res)=>res.sendFile('site/scripts/admin/auth-shell.js',{root,dotfiles:'deny'}));
  router.get('/admin/login',lookup,limitIssuance,async(req,res)=>{
    if(req.employee)return res.redirect(303,'/admin');
    res.type('html').send(await loginView(root,getToken(req)));
  });
  router.get('/api/v1/admin/auth/csrf',limitIssuance,(req,res)=>res.json({csrf:getToken(req)}));
  router.get('/api/v1/admin/auth/session',authenticate,(req,res)=>res.json({user:{id:req.employee.id,displayName:req.employee.displayName,role:req.employee.role},csrf:getToken(req)}));
  router.post(loginUrl,...body,formCsrf,async(req,res)=>{
    const username=normalizeUsername(req.body?.username);
    const password=req.body?.password;
    const json=!!req.is('application/json');
    async function fail(status,code,message) {
      if(json)return api(req,res,status,code,message);
      return res.status(status).type('html').send(await loginView(root,getToken(req),message));
    }
    if(activeChecks>=4)return busy(req,res);
    activeChecks++;
    try {
      let result;
      try {
        result=await throttle.attempt(username,async tx=>{
          const employee=username?await tx.employee.findUnique({where:{username}}):null;
          const verified=await verifyPassword(password,employee?.passwordHash);
          return employee?.active && verified && canAccess(employee.role,'dashboard')?employee:null;
        });
      } catch {return busy(req,res);}
      if(!result.allowed)return blocked(req,res,result.retryAfter);
      const employee=result.employee;
      if(!employee)return fail(401,'INVALID_CREDENTIALS','Неверный логин или пароль.');
      await sessionCall(req,'regenerate');
      await audit('LOGIN_SUCCESS',employee.id);
      req.session.issuedAt=Date.now();
      req.session.csrf=token();
      req.session.principal={id:employee.id,version:employee.authVersion,role:employee.role};
      try { await sessionCall(req,'save'); }
      catch(error) {
        delete req.session.principal;
        await sessionCall(req,'destroy').catch(()=>{});
        throw error;
      }
      return json?res.json({user:{id:employee.id,displayName:employee.displayName,role:employee.role},csrf:req.session.csrf}):res.redirect(303,'/admin');
    } finally { activeChecks--; }
  });
  router.post(logoutUrl,...body,formCsrf,authenticate,async(req,res)=>{
    const id=req.employee.id;
    await sessionCall(req,'destroy');
    res.clearCookie(sessions.name,sessions.cookie);
    await audit('LOGOUT',id);
    return req.is('application/json')?res.sendStatus(204):res.redirect(303,'/admin/login');
  });
  mountAdminPublications(router,client,authenticate);
  mountBookingManagement(router,client,authenticate);
  mountAnalytics(router,client,authenticate);
  router.get('/site/scripts/admin/analytics.js',guard,sessions.middleware,authenticate,(req,res)=>res.sendFile('site/scripts/admin/analytics.js',{root,dotfiles:'deny'}));
  mountAdminBooking(router,client,authenticate);
  router.get('/site/scripts/admin/booking-management.js',guard,sessions.middleware,authenticate,(req,res)=>res.sendFile('site/scripts/admin/booking-management.js',{root,dotfiles:'deny'}));
  router.get('/site/scripts/admin/booking-foundation.js',guard,sessions.middleware,authenticate,(req,res)=>res.sendFile('site/scripts/admin/booking-foundation.js',{root,dotfiles:'deny'}));
  router.get('/site/scripts/admin/publications.js',guard,sessions.middleware,authenticate,(req,res)=>res.sendFile('site/scripts/admin/publications.js',{root,dotfiles:'deny'}));
  for(const [url,page] of Object.entries(adminPages)){
    if(page==='login')continue;
    router.get(url,lookup,async(req,res)=>{
      if(!req.employee)return res.redirect(303,'/admin/login');
      if(!canAccess(req.employee.role,page))return res.status(403).send('Forbidden');
      res.type('html').send(await shellView(root,page,req.employee,getToken(req)));
    });
  }
  return router;
}
module.exports = { adminAuthRoutes };

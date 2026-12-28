'use strict';
const { randomBytes, timingSafeEqual } = require('node:crypto');
const { ABSOLUTE } = require('../services/admin-session');
const roles = Object.freeze({
  OWNER: Object.freeze(['dashboard','analytics','bookings','bookingArchive','halls','calendar','events','promotions','news','media','users','settings','audit']),
  MANAGER: Object.freeze(['dashboard','analytics','bookings','bookingArchive','halls','calendar','events','promotions','news','media','settings','audit']),
  ADMIN: Object.freeze(['dashboard','bookings','halls','calendar'])
});
const canAccess = (role, page) => Object.hasOwn(roles, role) && roles[role].includes(page);
function token() { return randomBytes(32).toString('base64url'); }
function equalToken(expected, received) {
  return typeof expected === 'string' && typeof received === 'string' &&
    /^[A-Za-z0-9_-]{43}$/.test(expected) && /^[A-Za-z0-9_-]{43}$/.test(received) &&
    timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}
function hasValidCsrf(req) {
  return req.get('origin') === req.app.locals.adminOrigin &&
    equalToken(req.session?.csrf, req.get('x-csrf-token') || req.body?.csrf);
}
function csrf(req, res, next) {
  if (!hasValidCsrf(req)) return res.status(403).json({error:{code:'FORBIDDEN',message:'Forbidden'}});
  next();
}
const sessionCall = (req, method) => new Promise((resolve,reject) => req.session[method](error => error ? reject(error) : resolve()));
async function readEmployee(req, client) {
  const principal = req.session?.principal;
  if (!principal) return null;
  if (!Number.isSafeInteger(req.session.issuedAt) || Date.now() >= req.session.issuedAt + ABSOLUTE) {
    await sessionCall(req,'regenerate');
    return null;
  }
  const user = await client.employee.findUnique({ where: { id: principal.id }, select: { id:true, username:true, displayName:true, role:true, active:true, authVersion:true } });
  if (!user || !user.active || user.authVersion !== principal.version || user.role !== principal.role || !Object.hasOwn(roles,user.role)) {
    await sessionCall(req,'regenerate');
    return null;
  }
  return user;
}
function requirePermission(page) {
  return (req,res,next) => {
    if (!req.employee) return res.status(401).json({error:{code:'UNAUTHORIZED',message:'Unauthorized'}});
    if (!canAccess(req.employee.role,page)) return res.status(403).json({error:{code:'FORBIDDEN',message:'Forbidden'}});
    next();
  };
}
module.exports = { roles, canAccess, token, equalToken, hasValidCsrf, csrf, sessionCall, readEmployee, requirePermission };

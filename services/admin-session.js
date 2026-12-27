'use strict';
const session = require('express-session');
const { createHash, randomBytes } = require('node:crypto');
const IDLE = 30 * 60 * 1000;
const ABSOLUTE = 8 * 60 * 60 * 1000;
const key = sid => createHash('sha256').update(sid).digest('hex');
class PrismaSessionStore extends session.Store {
  constructor(client) { super(); this.client = client; this.lastCleanup = 0; }
  expiry(value) {
    const absolute = (value.issuedAt || Date.now()) + ABSOLUTE;
    return new Date(Math.min(Date.now() + IDLE, absolute));
  }
  get(sid, cb) {
    this.client.adminSession.findUnique({ where: { id: key(sid) } }).then(row => {
      if (!row || row.expiresAt <= new Date()) return cb(null, null);
      cb(null, row.data);
    }, cb);
  }
  set(sid, value, cb) {
    const now = Date.now(), expiresAt = this.expiry(value);
    const data = JSON.parse(JSON.stringify(value));
    const id = key(sid);
    this.client.adminSession.upsert({ where: { id }, create: { id, data, expiresAt }, update: { data, expiresAt } }).then(() => {
      cb(null);
      if (now - this.lastCleanup > 60 * 60 * 1000) {
        this.lastCleanup = now;
        this.client.adminSession.deleteMany({ where: { expiresAt: { lte: new Date() } } }).catch(() => {});
      }
    }, cb);
  }
  touch(sid, value, cb) {
    this.client.adminSession.updateMany({ where: { id: key(sid), expiresAt: { gt: new Date() } }, data: { expiresAt: this.expiry(value) } }).then(() => cb(null), cb);
  }
  destroy(sid, cb) {
    this.client.adminSession.deleteMany({ where: { id: key(sid) } }).then(() => cb(null), cb);
  }
}
function createSession(client, auth) {
  const name = auth.secure ? '__Host-limerick_baran.sid' : 'limerick_baran.sid';
  const cookie = { httpOnly: true, secure: auth.secure, sameSite: 'strict', path: '/' };
  return { name, cookie, middleware: session({
    name, secret: auth.secret, store: new PrismaSessionStore(client),
    genid: () => randomBytes(32).toString('base64url'),
    resave: false, saveUninitialized: false, rolling: true,
    cookie: { ...cookie, maxAge: IDLE }
  }) };
}
module.exports = { createSession, PrismaSessionStore, IDLE, ABSOLUTE };

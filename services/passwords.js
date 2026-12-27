'use strict';
const { argon2, randomBytes, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const derive = promisify(argon2);
const params = Object.freeze({ memory: 65536, passes: 3, parallelism: 1, tagLength: 32 });
const prefix = '$argon2id$v=19$m=65536,t=3,p=1$';
function validPassword(value) {
  return typeof value === 'string' && [...value].length >= 12 && Buffer.byteLength(value) <= 512;
}
function normalizeUsername(value) {
  if (typeof value !== 'string') return null;
  // Existing 3-5 character accounts remain usable; new accounts require 6.
  return value.length >= 3 && value.length <= 64 && !/[^\x21-\x7e]/.test(value) ? value : null;
}
async function hashPassword(value) {
  if (!validPassword(value)) throw new Error('Password does not meet requirements');
  const nonce = randomBytes(16);
  const tag = await derive('argon2id', { ...params, message: Buffer.from(value), nonce });
  return prefix + nonce.toString('base64').replace(/=+$/,'') + '$' + tag.toString('base64').replace(/=+$/,'');
}
const dummyNonce = randomBytes(16), dummyTag = randomBytes(32);
async function verifyPassword(value, encoded) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > 512) return false;
  const rest = typeof encoded === 'string' && encoded.startsWith(prefix) ? encoded.slice(prefix.length) : '';
  const match = /^([A-Za-z0-9+/]{22})\$([A-Za-z0-9+/]{43})$/.exec(rest);
  const nonce = match ? Buffer.from(match[1], 'base64') : dummyNonce;
  const expected = match ? Buffer.from(match[2], 'base64') : dummyTag;
  const usable = !!match && nonce.length === 16 && expected.length === 32;
  const actual = await derive('argon2id', { ...params, message: Buffer.from(value || '\0'), nonce: usable ? nonce : dummyNonce });
  const equal = timingSafeEqual(actual, usable ? expected : dummyTag);
  return usable && equal;
}
module.exports = { hashPassword, verifyPassword, validPassword, normalizeUsername };

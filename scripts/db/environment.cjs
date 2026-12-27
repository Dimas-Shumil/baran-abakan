'use strict';

const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { readConfig } = require('../../config/env');

const profiles = Object.freeze({ development: '.env', production: '.env', test: '.env.test', acceptance: '.env.acceptance' });

function loadProfile(profile) {
  if (!Object.hasOwn(profiles, profile)) throw new Error('Specify development, test, acceptance or production');
  const env = dotenv.parse(fs.readFileSync(path.resolve(__dirname, '../..', profiles[profile])));
  if (env.APP_ENV !== profile) throw new Error('Profile mismatch');
  const expectedNode = profile === 'acceptance' ? 'production' : profile;
  if (env.NODE_ENV !== expectedNode) throw new Error('NODE_ENV profile mismatch');
  const config = readConfig(env);
  if (!config.database) throw new Error('DATABASE_URL missing');
  return config;
}

module.exports = { loadProfile };

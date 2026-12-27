'use strict';
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const {randomBytes} = require('node:crypto');
const {readConfig} = require('../config/env');

function configureLocalAuth(text, secret=randomBytes(32).toString('hex')) {
  const env=dotenv.parse(text);
  if(env.NODE_ENV!=='development'||env.APP_ENV!=='development')throw new Error('Development .env required');
  const current=readConfig(env);
  if(!current.database)throw new Error('Database configuration required');
  if(current.auth)return text; // Никогда не меняем действующий секрет.
  const origin='http://localhost:'+current.port;
  readConfig({...env,AUTH_SESSION_SECRET:secret,AUTH_ORIGIN:origin});
  const newline=text.includes('\r\n')?'\r\n':'\n';
  const lines=text.split(/\r?\n/).filter(line=>!/^\s*(?:export\s+)?AUTH_(?:SESSION_SECRET|ORIGIN)\s*=/.test(line));
  while(lines.length&&lines.at(-1)==='')lines.pop();
  return [...lines,'','AUTH_SESSION_SECRET='+secret,'AUTH_ORIGIN='+origin,''].join(newline);
}
function main() {
  if(process.argv.slice(2).join(' ')!=='--apply')throw new Error('Explicit confirmation required');
  const file=path.resolve(__dirname,'..','.env');
  const original=fs.readFileSync(file,'utf8');
  const next=configureLocalAuth(original);
  if(next!==original)fs.writeFileSync(file,next,{encoding:'utf8'});
  console.log(next===original?'Local auth already configured':'Local auth configured: OK');
}
if(require.main===module)try{main();}catch{console.error('Local auth setup refused. Check development .env and database settings.');process.exitCode=1;}
module.exports={configureLocalAuth};

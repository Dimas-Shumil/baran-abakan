'use strict';

const { Client } = require('pg');
const { assertIdentity } = require('../../config/database-safety');

async function verifiedConnection(config) {
  const { url, target, max, idleTimeoutMillis, ...options } = config.database;
  const client = new Client({ connectionString: url, ...options,
    options: '-c timezone=UTC -c search_path=public' });
  try {
    await client.connect();
    await assertIdentity(async sql => (await client.query(sql)).rows, target);
    return client;
  } catch (error) {
    await client.end().catch(() => {});
    throw error;
  }
}
module.exports = { verifiedConnection };

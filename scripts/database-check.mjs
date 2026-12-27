import { loadProfile } from './db/environment.cjs';
import { verifiedConnection } from './db/connection.cjs';
import pg from 'pg';
const { Client } = pg;
let connection;
try {
  const config = loadProfile(process.argv[2]);
  connection = await verifiedConnection(config);
  const { rows } = await connection.query(`SELECT datname, has_database_privilege(current_user,oid,'CONNECT') AS connect,
    has_database_privilege(current_user,oid,'CREATE') AS create,
    has_database_privilege(current_user,oid,'TEMP') AS temp
    FROM pg_database WHERE datallowconn ORDER BY datname`);
  console.table(rows);
  const schema = await connection.query(`SELECT nspname, pg_get_userbyid(nspowner) AS owner,
    has_schema_privilege(current_user,oid,'USAGE') AS usage,
    has_schema_privilege(current_user,oid,'CREATE') AS create
    FROM pg_namespace WHERE nspname='public'`);
  console.table(schema.rows);
  if (!schema.rows[0]?.usage || !schema.rows[0]?.create) throw new Error('Public schema privileges mismatch');
  // Реальные попытки только к двум другим новым базам; не читаем чужие данные.
  for (const name of ['limerick_baran','limerick_baran_test','limerick_baran_acceptance']) {
    if (name === config.database.target) continue;
    const url = new URL(config.database.url); url.pathname = '/' + name;
    const attempt = new Client({ connectionString: url.href, connectionTimeoutMillis: 5000 });
    try {
      await attempt.connect();
      throw new Error('Isolation failure');
    } catch (error) {
      if (error.code !== '42501' && error.code !== '28000') throw error;
      console.log(name + ': connection denied');
    } finally { await attempt.end().catch(() => {}); }
  }
  if (rows.some(r => r.datname !== config.database.target && r.connect)) {
    console.warn('PUBLIC may permit access to other databases; review ACLs separately. No changes made.');
  }
  console.log('Restaurant database identity and isolation: OK');
} catch {
  console.error('Database check failed or refused.');
  process.exitCode = 1;
} finally { await connection?.end(); }

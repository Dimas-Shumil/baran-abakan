'use strict';

const targets = Object.freeze({
  development: 'limerick_baran', production: 'limerick_baran',
  test: 'limerick_baran_test', acceptance: 'limerick_baran_acceptance'
});

function validateTarget(appEnv, connectionString) {
  const target = targets[appEnv];
  if (!Object.hasOwn(targets, appEnv)) throw new Error('Invalid APP_ENV');
  let url;
  try { url = new URL(connectionString); } catch { throw new Error('Invalid DATABASE_URL'); }
  // Строгий локальный формат без параметров смены пользователя, БД или search_path.
  if (!['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
      url.port !== '5432' || url.pathname !== '/' + target ||
      url.username !== target || !url.password || url.search || url.hash) {
    throw new Error('DATABASE_URL does not match APP_ENV or allowed connection format');
  }
  return target;
}

async function assertIdentity(query, target) {
  const rows = await query(`SELECT current_database() AS db, current_user AS role,
    session_user AS login, r.rolsuper, r.rolcreatedb, r.rolcreaterole,
    r.rolreplication, r.rolbypassrls, r.rolcanlogin,
    EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=r.oid) AS memberships,
    d.datdba = r.oid AS owner
    FROM pg_roles r JOIN pg_database d ON d.datname=current_database()
    WHERE r.rolname=current_user`);
  const v = rows[0];
  if (!v || v.db !== target || v.role !== target || v.login !== target ||
      !v.rolcanlogin || v.rolsuper || v.rolcreatedb || v.rolcreaterole || v.rolreplication ||
      v.rolbypassrls || v.memberships || !v.owner) {
    throw new Error('Database identity or privileges mismatch');
  }
  // Не допускаем подключение к другим окружениям ресторана.
  const cross = await query(`SELECT datname FROM pg_database
    WHERE datname IN ('limerick_baran','limerick_baran_test','limerick_baran_acceptance')
      AND datname <> current_database() AND has_database_privilege(current_user, oid, 'CONNECT')`);
  if (cross.length) throw new Error('Restaurant database isolation mismatch');
}

module.exports = { targets, validateTarget, assertIdentity };

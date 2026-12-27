-- Только читающий аудит; выполнять в postgres.
\set ON_ERROR_STOP on
-- До создания ролей: проверить, какие базы разрешают CONNECT через PUBLIC.
SELECT d.datname, pg_get_userbyid(d.datdba) AS owner,
       EXISTS (SELECT 1 FROM aclexplode(COALESCE(d.datacl,acldefault('d',d.datdba))) a
         WHERE a.grantee=0 AND a.privilege_type='CONNECT') AS public_connect
FROM pg_database d WHERE d.datallowconn ORDER BY d.datname;
SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls FROM pg_roles
WHERE rolname IN ('limerick_baran','limerick_baran_test','limerick_baran_acceptance');
SELECT r.rolname, d.datname, pg_get_userbyid(d.datdba) AS owner,
       has_database_privilege(r.oid,d.oid,'CONNECT') AS can_connect,
       has_database_privilege(r.oid,d.oid,'TEMP') AS can_temp,
       has_database_privilege(r.oid,d.oid,'CREATE') AS can_create
FROM pg_roles r CROSS JOIN pg_database d
WHERE r.rolname IN ('limerick_baran','limerick_baran_test','limerick_baran_acceptance')
ORDER BY r.rolname,d.datname;
SELECT r.rolname, m.roleid::regrole AS member_of
FROM pg_auth_members m JOIN pg_roles r ON r.oid=m.member
WHERE r.rolname IN ('limerick_baran','limerick_baran_test','limerick_baran_acceptance');

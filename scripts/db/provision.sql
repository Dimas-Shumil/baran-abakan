-- Выполнять только от postgres через psql -d postgres -f scripts/db/provision.sql.
-- Остановиться при любом конфликте имён; существующие объекты не изменяются.
\set ON_ERROR_STOP on
DO $guard$
BEGIN
 IF current_database() <> 'postgres' OR NOT EXISTS (
   SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolsuper
 ) THEN RAISE EXCEPTION 'Run as administrator in postgres'; END IF;
 IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('limerick_baran','limerick_baran_test','limerick_baran_acceptance'))
 OR EXISTS (SELECT 1 FROM pg_database WHERE datname IN ('limerick_baran','limerick_baran_test','limerick_baran_acceptance'))
 THEN RAISE EXCEPTION 'Target already exists; stop and inspect'; END IF;
END $guard$;
CREATE ROLE limerick_baran NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE limerick_baran_test NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE limerick_baran_acceptance NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
\password limerick_baran
\password limerick_baran_test
\password limerick_baran_acceptance
CREATE DATABASE limerick_baran OWNER limerick_baran TEMPLATE template0 ALLOW_CONNECTIONS false;
REVOKE ALL ON DATABASE limerick_baran FROM PUBLIC;
ALTER DATABASE limerick_baran ALLOW_CONNECTIONS true;
CREATE DATABASE limerick_baran_test OWNER limerick_baran_test TEMPLATE template0 ALLOW_CONNECTIONS false;
REVOKE ALL ON DATABASE limerick_baran_test FROM PUBLIC;
ALTER DATABASE limerick_baran_test ALLOW_CONNECTIONS true;
CREATE DATABASE limerick_baran_acceptance OWNER limerick_baran_acceptance TEMPLATE template0 ALLOW_CONNECTIONS false;
REVOKE ALL ON DATABASE limerick_baran_acceptance FROM PUBLIC;
ALTER DATABASE limerick_baran_acceptance ALLOW_CONNECTIONS true;
ALTER ROLE limerick_baran LOGIN;
ALTER ROLE limerick_baran_test LOGIN;
ALTER ROLE limerick_baran_acceptance LOGIN;

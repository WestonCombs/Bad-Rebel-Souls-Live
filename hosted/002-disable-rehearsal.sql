-- Review only. Restore the booking-closed preview before applying this approved database rollback.
BEGIN;
DO $guard$
BEGIN
  IF current_user <> session_user
     OR current_setting('server_version_num')::integer / 10000 <> 17
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles
         WHERE rolname=current_user AND rolcreaterole AND NOT rolsuper) THEN
    RAISE EXCEPTION 'Expected the reviewed PostgreSQL 17 non-superuser installer session.';
  END IF;
END
$guard$;
GRANT brs_rehearsal_owner TO CURRENT_USER WITH SET TRUE, INHERIT FALSE;
SET LOCAL ROLE brs_rehearsal_owner;
REVOKE EXECUTE ON FUNCTION brs_booking_rehearsal.booking_api(text,jsonb) FROM brs_rehearsal_runtime;
REVOKE USAGE ON SCHEMA brs_booking_rehearsal FROM brs_rehearsal_runtime;
RESET ROLE;
REVOKE brs_rehearsal_owner FROM CURRENT_USER GRANTED BY CURRENT_USER;
ALTER ROLE brs_rehearsal_runtime NOLOGIN;
DO $check$
BEGIN
  IF pg_catalog.pg_has_role(current_user,'brs_rehearsal_owner','SET')
     OR pg_catalog.pg_has_role(current_user,'brs_rehearsal_owner','USAGE')
     OR EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
         WHERE n.nspname='brs_booking_rehearsal' AND p.proname='booking_api'
           AND pg_catalog.has_function_privilege('brs_rehearsal_runtime',p.oid,'EXECUTE'))
     OR pg_catalog.has_schema_privilege('brs_rehearsal_runtime','brs_booking_rehearsal','USAGE') THEN
    RAISE EXCEPTION 'Unexpected remaining rehearsal access. Rollback transaction aborted.';
  END IF;
END
$check$;
COMMIT;
-- The synthetic records and schema are retained. No unrelated object is changed.

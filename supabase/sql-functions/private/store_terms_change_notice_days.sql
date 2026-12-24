CREATE OR REPLACE FUNCTION private.store_terms_change_notice_days() RETURNS integer
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 30 $$;

CREATE OR REPLACE FUNCTION private.external_spend_limit_cents() RETURNS bigint
    LANGUAGE sql IMMUTABLE
    SET search_path TO ''
    AS $$ select 1000::bigint $$;

CREATE OR REPLACE FUNCTION private.capacity_adjustments_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin raise exception 'capacity adjustments are append-only' using errcode = '55000'; end; $$;

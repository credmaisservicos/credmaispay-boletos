CREATE OR REPLACE FUNCTION private.immutable_bank_charge() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin raise exception 'bank charge history is immutable' using errcode = '22023'; end $$;

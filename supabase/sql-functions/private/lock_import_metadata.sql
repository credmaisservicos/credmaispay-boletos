CREATE OR REPLACE FUNCTION private.lock_import_metadata() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  raise exception 'import provenance is immutable' using errcode='22023';
end;
$$;

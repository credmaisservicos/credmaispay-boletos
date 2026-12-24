CREATE OR REPLACE FUNCTION private.prevent_published_store_terms_changes() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  raise exception 'published store terms are immutable' using errcode = '55000';
end;
$$;

CREATE OR REPLACE FUNCTION private.version_store_note_completion() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if new.done is distinct from old.done then new.done_changed_at := clock_timestamp(); end if;
  return new;
end $$;

CREATE OR REPLACE FUNCTION private.capacity_snapshots_immutable() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO ''
    AS $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;
  raise exception 'capacity snapshots are append-only' using errcode = '55000';
end; $$;

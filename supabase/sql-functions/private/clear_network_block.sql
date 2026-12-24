CREATE OR REPLACE FUNCTION private.clear_network_block() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.network_blocked_at is not distinct from old.network_blocked_at then new.network_blocked_at := null; end if;
  return new;
end;
$$;

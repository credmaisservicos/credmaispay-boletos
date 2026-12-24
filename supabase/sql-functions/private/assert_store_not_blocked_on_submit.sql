CREATE OR REPLACE FUNCTION private.assert_store_not_blocked_on_submit() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if new.status = 'submitted' and old.status is distinct from 'submitted' and private.store_is_blocked(new.store_id) then
    raise exception 'store blocked: setup fee overdue' using errcode = 'P0001', hint = 'store_blocked';
  end if;
  return new;
end;
$$;

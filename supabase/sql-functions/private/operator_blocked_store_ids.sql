CREATE OR REPLACE FUNCTION private.operator_blocked_store_ids() RETURNS TABLE(store_id uuid)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  return query select b.store_id from private.store_setup_blocks b;
end;
$$;

CREATE OR REPLACE FUNCTION public.store_billing_block(p_store_id uuid DEFAULT NULL::uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := coalesce(p_store_id, (select private.current_store_id()));
begin
  if v_store is null then return false; end if;
  if not (select private.is_operator()) and v_store is distinct from (select private.current_store_id()) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  return private.store_is_blocked(v_store);
end;
$$;

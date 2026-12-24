CREATE OR REPLACE FUNCTION private.store_api_read_unit(p_key_id uuid, p_scope text) RETURNS uuid
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select k.store_id into v_store from private.api_keys k join public.stores s on s.id=k.store_id and s.active
    join private.store_api_runtime r on r.singleton and r.environment=k.environment
    where k.id=p_key_id and k.revoked_at is null and k.plan_code is not null and p_scope=any(k.scopes);
  if v_store is null or coalesce(private.store_is_blocked(v_store),true) then raise exception 'unit scope required' using errcode='42501'; end if;
  return v_store;
end;
$$;

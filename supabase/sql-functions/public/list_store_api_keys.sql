CREATE OR REPLACE FUNCTION public.list_store_api_keys(p_store_id uuid) RETURNS TABLE(id uuid, name text, environment text, prefix text, scopes text[], created_at timestamp with time zone, last_used_at timestamp with time zone, revoked_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=(select private.current_store_id());
begin
  if v_store is null or p_store_id is distinct from v_store or not (select private.is_store_admin()) then
    raise exception 'unit administrator required' using errcode='42501';
  end if;
  return query select k.id,k.name,k.environment,k.prefix,k.scopes,k.created_at,k.last_used_at,k.revoked_at
    from private.api_keys k where k.store_id=v_store order by (k.revoked_at is not null),k.created_at desc,k.id;
end;
$$;

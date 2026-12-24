CREATE OR REPLACE FUNCTION public.revoke_store_api_key(p_store_id uuid, p_key_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid:=(select private.current_store_id());
  v_actor uuid:=(select auth.uid());
  v_prefix text;
  v_environment text;
  v_scopes text[];
begin
  if v_store is null or p_store_id is distinct from v_store or v_actor is null or not (select private.is_store_admin()) then
    raise exception 'unit administrator required' using errcode='42501';
  end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;

  update private.api_keys k set revoked_at=now() where k.store_id=v_store and k.id=p_key_id and k.revoked_at is null
    returning k.prefix,k.environment,k.scopes into v_prefix,v_environment,v_scopes;
  if not found then
    if exists(select 1 from private.api_keys k where k.store_id=v_store and k.id=p_key_id and k.revoked_at is not null) then return true; end if;
    raise exception 'key unavailable' using errcode='42501';
  end if;

  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'integration.api_key_revoked',jsonb_build_object('id',p_key_id,'environment',v_environment,'prefix',v_prefix,'scopes',v_scopes));
  return true;
end;
$$;

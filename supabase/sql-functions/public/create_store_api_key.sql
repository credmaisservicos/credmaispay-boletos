CREATE OR REPLACE FUNCTION public.create_store_api_key(p_store_id uuid, p_request_id uuid, p_name text, p_environment text, p_scopes text[]) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid:=(select private.current_store_id());
  v_actor uuid:=(select auth.uid());
  v_name text:=btrim(p_name);
  v_scopes text[];
  v_key text;
  v_prefix text;
  v_id uuid;
begin
  if v_store is null or p_store_id is distinct from v_store or v_actor is null or not (select private.is_store_admin())
    or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'active unit administrator required' using errcode='42501';
  end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_request_id is null or v_name is null or length(v_name) not between 1 and 80 or v_name ~ '[[:cntrl:]]'
    or p_environment is null or p_environment not in ('live','test') or not private.valid_store_api_key_scopes(p_scopes) then
    raise exception 'invalid key metadata or scopes' using errcode='22023';
  end if;

  select array_agg(distinct s.scope order by s.scope) into v_scopes from unnest(p_scopes) s(scope);
  v_key:='cmp_'||p_environment||'_'||translate(rtrim(encode(extensions.gen_random_bytes(32),'base64'),'='),'+/','-_');
  v_prefix:=left(v_key,17);
  insert into private.api_keys(store_id,request_id,name,environment,prefix,key_hash,scopes,created_by)
  values(v_store,p_request_id,v_name,p_environment,v_prefix,extensions.digest(v_key,'sha256'),v_scopes,v_actor)
  on conflict(store_id,request_id) do nothing returning id into v_id;
  if v_id is null then return null; end if;

  insert into public.audit_events(store_id,actor_id,event_type,details)
  values(v_store,v_actor,'integration.api_key_created',jsonb_build_object('id',v_id,'environment',p_environment,'prefix',v_prefix,'scopes',v_scopes));
  return v_key;
end;
$$;

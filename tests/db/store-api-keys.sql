-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_owner uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_other_store uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_other uuid:=current_setting('qa.delivery.user_b')::uuid;
  v_staff uuid:=gen_random_uuid();
  v_request uuid:=gen_random_uuid();
  v_id uuid;
  v_test_id uuid;
  v_live text;
  v_test text;
  v_recent bigint:=floor(extract(epoch from now()));
  v_claims jsonb:=jsonb_build_object('role','authenticated','aal','aal2','amr',
    jsonb_build_array(jsonb_build_object('method','totp','timestamp',v_recent)));
begin
  insert into auth.users(id,email) values(v_staff,v_staff||'@example.test');
  insert into public.user_memberships(user_id,store_id,role,staff_profile)
    values(v_staff,v_store,'store_staff','gerente');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
    select gen_random_uuid(),id,'verified','totp',now(),now() from unnest(array[v_owner,v_other,v_staff]) as u(id);

  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  perform set_config('request.jwt.claims',(jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2','amr',
    jsonb_build_array(jsonb_build_object('method','totp','timestamp',v_recent-301))))::text,true);
  set local role authenticated;
  begin
    perform public.create_store_api_key(v_store,v_request,'PDV QA','live',array['produtos:ler']);
    raise exception 'creating a credential without fresh MFA was allowed';
  exception when sqlstate '28000' then null; end;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_owner))::text,true);
  begin
    perform public.create_store_api_key(v_other_store,v_request,'PDV QA','live',array['produtos:ler']);
    raise exception 'a stale or forged unit could issue a credential';
  exception when insufficient_privilege then null; end;
  begin
    perform public.create_store_api_key(v_store,v_request,'PDV QA','live',array['*']);
    raise exception 'unbounded scopes could be issued';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.create_store_api_key(v_store,v_request,'PDV QA','live','{}');
    raise exception 'a credential with no explicit permissions was issued';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.create_store_api_key(v_store,v_request,'PDV QA','other',array['produtos:ler']);
    raise exception 'an unknown environment was allowed';
  exception when invalid_parameter_value then null; end;
  v_live:=public.create_store_api_key(v_store,v_request,'PDV QA','live',array['produtos:ler']);
  v_test:=public.create_store_api_key(v_store,gen_random_uuid(),'Conferência QA','test',array['solicitacoes:ler']);
  if v_live is null or v_live !~ '^cmp_live_[A-Za-z0-9_-]{43}$'
    or v_test is null or v_test !~ '^cmp_test_[A-Za-z0-9_-]{43}$'
    or public.create_store_api_key(v_store,v_request,'Mesmo envio','live',array['vendas:ler']) is not null then
    raise exception 'key format or one-time display on retry is wrong';
  end if;
  select id into strict v_id from public.list_store_api_keys(v_store) where prefix=left(v_live,17);
  select id into strict v_test_id from public.list_store_api_keys(v_store) where prefix=left(v_test,17);
  if not exists(select 1 from public.list_store_api_keys(v_store) k where k.id=v_id and k.scopes=array['produtos:ler']
      and k.last_used_at is null and k.revoked_at is null and k.environment='live')
    or exists(select 1 from public.list_store_api_keys(v_store) k where to_jsonb(k) ?| array['key_hash','credential']) then
    raise exception 'the key listing exposes secret material or misses scope/use fields';
  end if;
  reset role;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_staff))::text,true);
  set local role authenticated;
  begin
    perform public.list_store_api_keys(v_store);
    raise exception 'non-admin staff could list keys';
  exception when insufficient_privilege then null; end;
  begin
    perform public.create_store_api_key(v_store,gen_random_uuid(),'Equipe QA','test',array['produtos:ler']);
    raise exception 'staff could issue keys';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other_store)::text,true);
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_other))::text,true);
  set local role authenticated;
  if exists(select 1 from public.list_store_api_keys(v_other_store)) then raise exception 'API keys leaked between units'; end if;
  begin
    perform public.revoke_store_api_key(v_other_store,v_id);
    raise exception 'a different unit could revoke a guessed key';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.revoke_store_api_key(v_store,v_id);
    raise exception 'revocation without recent MFA was allowed';
  exception when sqlstate '28000' then null; end;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_owner))::text,true);
  if not public.revoke_store_api_key(v_store,v_id) then raise exception 'revocation failed'; end if;
  if not public.revoke_store_api_key(v_store,v_id) then raise exception 'revocation retry failed'; end if;
  if not exists(select 1 from public.list_store_api_keys(v_store) where id=v_id and revoked_at is not null)
    or not exists(select 1 from public.list_store_api_keys(v_store) where id=v_test_id and revoked_at is null) then
    raise exception 'revocation changed the wrong credential or its state is hidden';
  end if;
  reset role;

  if (select count(*) from private.api_keys where store_id=v_store)<>2
    or not exists(select 1 from private.api_keys where id=v_id and created_by=v_owner and key_hash=extensions.digest(v_live,'sha256'))
    or not exists(select 1 from private.api_keys where id=v_test_id and key_hash=extensions.digest(v_test,'sha256'))
    or exists(select 1 from private.api_keys k where to_jsonb(k)::text like '%'||v_live||'%' or to_jsonb(k)::text like '%'||v_test||'%') then
    raise exception 'credentials were persisted in plaintext or retry duplicated the issuance';
  end if;
  if has_table_privilege('authenticated','private.api_keys','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','public.list_store_api_keys(uuid)','EXECUTE')
    or has_function_privilege('anon','public.create_store_api_key(uuid,uuid,text,text,text[])','EXECUTE')
    or has_function_privilege('anon','public.revoke_store_api_key(uuid,uuid)','EXECUTE') then
    raise exception 'anonymous or direct access to key management was granted';
  end if;
  if (select count(*) from public.audit_events where store_id=v_store and actor_id=v_owner and event_type='integration.api_key_created')<>2
    or (select count(*) from public.audit_events where store_id=v_store and actor_id=v_owner and event_type='integration.api_key_revoked')<>1
    or exists(select 1 from public.audit_events where store_id=v_store and event_type like 'integration.api_key_%'
      and (details ?| array['key_hash','credential'] or details::text like '%'||v_live||'%' or details::text like '%'||v_test||'%')) then
    raise exception 'audit events are duplicated, incomplete, or contain secret material';
  end if;
end;
$$;

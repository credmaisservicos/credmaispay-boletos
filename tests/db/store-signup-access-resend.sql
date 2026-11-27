do $$
declare
  v_actor uuid := gen_random_uuid();
  v_user uuid := gen_random_uuid();
  v_store uuid := gen_random_uuid();
  v_other uuid := gen_random_uuid();
  v_email text := v_user || '@example.invalid';
  v_claims jsonb;
  v_context jsonb;
begin
  insert into auth.users(id,email) values (v_actor,v_actor||'@example.invalid'),(v_user,v_email);
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_actor,'verified','totp',now(),now());
  insert into public.user_memberships(user_id,role,operator_role) values (v_actor,'operator','admin');
  insert into public.stores(id,name,slug) values (v_store,'Loja QA',v_store::text),(v_other,'Outra loja QA',v_other::text);
  insert into public.store_signup_requests(data,origin,status,store_id)
  values (jsonb_build_object('responsible_email',upper(v_email)),'site','approved',v_store),
    (jsonb_build_object('responsible_email',v_email),'site','pending',v_other);
  v_claims := jsonb_build_object('role','authenticated','sub',v_actor,'aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)));
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  if public.operator_store_signup_invitation(v_other) is not null then raise exception 'unapproved signup offered an invite'; end if;
  v_context := public.operator_store_signup_invitation(v_store);
  if v_context->>'state' is distinct from 'pending' or v_context->>'email' is distinct from v_email then
    raise exception 'approved email was not bound to the invite';
  end if;
  begin
    perform public.operator_store_signup_invitation(v_store,true);
    raise exception 'old confirmation could reserve the delivery';
  exception when invalid_authorization_specification then null;
  end;
  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))))::text,true);
  v_context := public.operator_store_signup_invitation(v_store,true);
  if v_context->>'state' is distinct from 'pending' then raise exception 'invitation was not reserved'; end if;
  v_context := public.operator_store_signup_invitation(v_store,true);
  if v_context->>'state' is distinct from 'cooldown' then raise exception 'concurrent or repeated delivery was not limited'; end if;
  reset role;
  insert into public.user_memberships(user_id,role,store_id,active) values (v_user,'store_admin',v_other,true);
  set local role authenticated;
  v_context := public.operator_store_signup_invitation(v_store,true);
  if v_context->>'state' is distinct from 'conflict' then raise exception 'invite ignored an existing other-unit access'; end if;
  reset role;
  update public.user_memberships set store_id=v_store where user_id=v_user;
  update auth.users set email_confirmed_at=now() where id=v_user;
  set local role authenticated;
  v_context := public.operator_store_signup_invitation(v_store,true);
  if v_context->>'state' is distinct from 'active' then raise exception 'confirmed account was offered a new invitation'; end if;
  reset role;
  update public.user_memberships set operator_role='analyst' where user_id=v_actor;
  set local role authenticated;
  begin
    perform public.operator_store_signup_invitation(v_store);
    raise exception 'analyst could get an invitation target';
  exception when insufficient_privilege then null;
  end;
end $$;

do $$
declare
  v_admin uuid:=gen_random_uuid();
  v_target uuid:=gen_random_uuid();
  v_store uuid:=gen_random_uuid();
  v_claims jsonb;
begin
  insert into auth.users(id,email) values(v_admin,v_admin||'@example.invalid'),(v_target,v_target||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_admin,'operator','admin');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_admin,'verified','totp',now(),now());
  insert into public.stores(id,slug,name) values(v_store,'mfa-finance-qa-'||v_store,'Loja QA');

  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_admin,
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)));
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  begin
    perform public.assign_operator(v_target,'finance');
    raise exception 'old factor granted operator access';
  exception when invalid_authorization_specification then null; end;
  begin
    perform public.set_operator_access(v_target,'finance',true);
    raise exception 'old factor changed operator access';
  exception when invalid_authorization_specification then null; end;
  begin
    perform public.set_store_payout_destination(v_store,'pix','qa@example.invalid','EMAIL');
    raise exception 'old factor changed the store payout destination';
  exception when invalid_authorization_specification then null; end;
  begin
    perform public.approve_store_advance(gen_random_uuid());
    raise exception 'old factor tried to approve a payout';
  exception when invalid_authorization_specification then null; end;

  perform set_config('request.jwt.claims',jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))))::text,true);
  perform public.assign_operator(v_target,'finance');
  perform public.set_operator_access(v_target,'analyst',true);
  perform public.set_store_payout_destination(v_store,'pix','qa@example.invalid','EMAIL');
  reset role;
  if not exists(select 1 from public.user_memberships where user_id=v_target and operator_role='analyst')
    or not exists(select 1 from public.stores where id=v_store and payout_destination='qa@example.invalid') then
    raise exception 'recent MFA did not authorize the intended changes';
  end if;
end;
$$;

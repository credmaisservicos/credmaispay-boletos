do $$
declare
  v_admin uuid:=gen_random_uuid();
  v_reviewer uuid:=gen_random_uuid();
  v_change uuid:=gen_random_uuid();
  v_cpf text:='39211234012';
  v_claims jsonb;
  v_validity integer;
  v_recent jsonb;
  v_request uuid;
begin
  select approval_valid_days into v_validity from public.platform_settings where singleton;
  insert into auth.users(id,email) values(v_admin,v_admin||'@example.invalid'),(v_reviewer,v_reviewer||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_admin,'operator','admin'),(v_reviewer,'operator','admin');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_admin,'verified','totp',now(),now()),(gen_random_uuid(),v_reviewer,'verified','totp',now(),now());
  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_admin,
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)));
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  begin
    perform public.set_approval_validity(9);
    raise exception 'expired confirmation changed approval validity';
  exception when invalid_authorization_specification then null; end;
  begin
    perform public.set_auto_approval(false,50000,3);
    raise exception 'expired confirmation changed automatic approval';
  exception when invalid_authorization_specification then null; end;
  begin
    perform public.set_cpf_credit_limit(v_cpf,50000,'QA');
    raise exception 'expired confirmation changed CPF limit';
  exception when invalid_authorization_specification then null; end;
  begin
    perform public.revert_platform_settings(v_change,array['approval_valid_days']);
    raise exception 'expired confirmation could restore a credit setting';
  exception when invalid_authorization_specification then null; end;

  v_recent:=jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))));
  perform set_config('request.jwt.claims',v_recent::text,true);
  perform public.set_approval_validity(9);
  perform public.set_auto_approval(false,50000,3);
  select id into v_request from public.pending_financial_setting_approvals(0) where action='setting:automatic' and requested_by_me;
  if v_request is not null then
    perform set_config('request.jwt.claims',(v_recent||jsonb_build_object('sub',v_reviewer))::text,true);
    if public.approve_financial_settings(v_request) is distinct from 'approved' then
      raise exception 'second admin could not confirm the automatic approval policy';
    end if;
    perform set_config('request.jwt.claims',v_recent::text,true);
  end if;
  begin
    perform public.set_auto_approval(true,-1,3);
    raise exception 'negative automatic approval ceiling accepted';
  exception when check_violation then null; end;
  begin
    perform public.set_auto_approval(true,10000001,3);
    raise exception 'automatic approval ceiling above limit accepted';
  exception when check_violation then null; end;
  begin
    perform public.set_auto_approval(true,50000,0);
    raise exception 'minimum paid installments below one accepted';
  exception when check_violation then null; end;
  begin
    perform public.set_auto_approval(true,50000,101);
    raise exception 'minimum paid installments above one hundred accepted';
  exception when check_violation then null; end;
  perform public.set_cpf_credit_limit(v_cpf,50000,'QA');
  reset role;
  if not exists(select 1 from public.platform_settings where singleton and approval_valid_days=9 and not auto_approve_enabled
      and auto_approve_max_cents=50000 and auto_approve_min_paid=3)
    or not exists(select 1 from public.cpf_credit_limits where cpf=v_cpf and limit_cents=50000) then
    raise exception 'recent confirmation did not authorize credit settings';
  end if;
  insert into public.security_events(id,actor_id,event_type,details)
  values(v_change,v_admin,'settings.changed',jsonb_build_object('approval_valid_days',jsonb_build_object('de',v_validity,'para',9)));
  set local role authenticated;
  perform public.revert_platform_settings(v_change,array['approval_valid_days']);
  reset role;
  if (select approval_valid_days from public.platform_settings where singleton) is distinct from v_validity then
    raise exception 'recent confirmation did not authorize restoring the setting';
  end if;
end;
$$;

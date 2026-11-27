do $$
declare
  v_admin uuid:=gen_random_uuid();
  v_reviewer uuid:=gen_random_uuid();
  v_finance uuid:=gen_random_uuid();
  v_rate integer;
  v_proposed integer;
  v_newer integer;
  v_result text;
  v_event uuid;
  v_request uuid;
  v_stale_request uuid;
  v_claims jsonb:=jsonb_build_object('role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
  v_stale jsonb:=jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))-301));
begin
  insert into auth.users(id,email)
    values(v_admin,v_admin||'@example.invalid'),(v_reviewer,v_reviewer||'@example.invalid'),(v_finance,v_finance||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role)
    values(v_admin,'operator','admin'),(v_reviewer,'operator','admin'),(v_finance,'operator','finance');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
    values(gen_random_uuid(),v_admin,'verified','totp',now(),now()),(gen_random_uuid(),v_reviewer,'verified','totp',now(),now()),
      (gen_random_uuid(),v_finance,'verified','totp',now(),now());
  update public.platform_settings set dual_approval_limit_cents=null where singleton;
  select default_addon_rate_bps into v_rate from public.platform_settings where singleton;
  v_proposed:=case when v_rate=500 then 501 else 500 end;
  v_newer:=case when v_rate=502 then 503 else 502 end;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_admin))::text,true);
  set local role authenticated;
  v_result:=public.set_default_addon_rate(v_proposed);
  if v_result is distinct from 'awaiting_second'
    or (select default_addon_rate_bps from public.platform_settings where singleton) is distinct from v_rate then
    raise exception 'the first admin or null threshold applied a rate change (result %)',v_result;
  end if;
  select id into v_request from public.pending_financial_setting_approvals(0) where action='setting:rates' and requested_by_me
    and review_details->'before'->>'default_addon_rate_bps'=v_rate::text and review_details->'after'->>'default_addon_rate_bps'=v_proposed::text;
  if v_request is null or public.approve_financial_settings(v_request) is distinct from 'own_request' then
    raise exception 'the first admin confirmed their own request or the rate snapshot is missing';
  end if;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_finance))::text,true);
  if exists(select 1 from public.pending_financial_setting_approvals(0)) then raise exception 'finance read an admin settings queue'; end if;
  begin
    perform public.approve_financial_settings(v_request);
    raise exception 'finance confirmed an admin setting';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims',(v_stale||jsonb_build_object('sub',v_reviewer))::text,true);
  begin
    perform public.approve_financial_settings(v_request);
    raise exception 'stale confirmation applied a sensitive setting';
  exception when invalid_authorization_specification then null;
  end;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_reviewer))::text,true);
  v_result:=public.approve_financial_settings(v_request);
  if v_result is distinct from 'approved'
    or (select default_addon_rate_bps from public.platform_settings where singleton) is distinct from v_proposed then
    raise exception 'the independent admin could not apply the exact approved change (result %)',v_result;
  end if;
  reset role;
  if not exists(select 1 from public.audit_events where event_type='finance.setting_change_applied' and actor_id=v_reviewer
    and details->>'request_id'=v_request::text and details->>'requested_by'=v_admin::text
    and details->'before'->>'default_addon_rate_bps'=v_rate::text and details->'after'->>'default_addon_rate_bps'=v_proposed::text) then
    raise exception 'audit lost the actors or the exact rates';
  end if;
  select id into v_event from public.security_events where event_type='settings.changed' and actor_id=v_reviewer
    and details->'default_addon_rate_bps'->>'para'=v_proposed::text;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_admin))::text,true);
  set local role authenticated;
  v_result:=public.revert_platform_settings(v_event,array['default_addon_rate_bps']);
  if v_result is distinct from 'awaiting_second'
    or (select default_addon_rate_bps from public.platform_settings where singleton) is distinct from v_proposed then
    raise exception 'Desfazer bypassed independent approval';
  end if;
  select id into v_request from public.pending_financial_setting_approvals(0) where action='setting:revert' and requested_by_me;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_reviewer))::text,true);
  v_result:=public.approve_financial_settings(v_request);
  if v_result is distinct from 'approved'
    or (select default_addon_rate_bps from public.platform_settings where singleton) is distinct from v_rate then
    raise exception 'approved historical restore failed (result %)',v_result;
  end if;

  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_admin))::text,true);
  perform public.set_default_addon_rate(v_proposed);
  select id into v_stale_request from public.pending_financial_setting_approvals(0) where action='setting:rates' and requested_by_me;
  reset role;
  update public.platform_settings set default_addon_rate_bps=v_newer where singleton;
  perform set_config('request.jwt.claims',(v_claims||jsonb_build_object('sub',v_reviewer))::text,true);
  set local role authenticated;
  v_result:=public.approve_financial_settings(v_stale_request);
  if v_result is distinct from 'changed'
    or exists(select 1 from public.pending_financial_setting_approvals(0) where id=v_stale_request)
    or (select default_addon_rate_bps from public.platform_settings where singleton) is distinct from v_newer then
    raise exception 'a stale first approval applied over a newer setting (result %)',v_result;
  end if;
  reset role;
end;
$$;

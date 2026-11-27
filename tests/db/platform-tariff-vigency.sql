do $$
declare
  v_first uuid:=gen_random_uuid();
  v_second uuid:=gen_random_uuid();
  v_owner uuid:=gen_random_uuid();
  v_other_owner uuid:=gen_random_uuid();
  v_store uuid:=gen_random_uuid();
  v_exempt uuid:=gen_random_uuid();
  v_old public.platform_settings;
  v_result text;
  v_request uuid;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_effective date:=v_today+30;
  v_commission integer;
  v_monthly bigint;
  v_setup bigint;
  v_jwt jsonb:=jsonb_build_object('role','authenticated','aal','aal2',
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now())))));
begin
  select * into v_old from public.platform_settings where singleton;
  v_commission:=case when v_old.commission_rate_bps=612 then 613 else 612 end;
  v_monthly:=case when v_old.monthly_fee_cents=14200 then 14300 else 14200 end;
  v_setup:=case when v_old.setup_fee_cents=15500 then 15600 else 15500 end;
  insert into auth.users(id,email) values(v_first,v_first||'@example.invalid'),(v_second,v_second||'@example.invalid'),
    (v_owner,v_owner||'@example.invalid'),(v_other_owner,v_other_owner||'@example.invalid');
  insert into public.stores(id,name,slug,billing_start_on,commission_rate_bps,monthly_fee_cents,setup_fee_cents) values
    (v_store,'Tarifas QA','tariff-qa-'||v_store,v_today-19,null,null,null),
    (v_exempt,'Tarifas próprias QA','tariff-qa-'||v_exempt,v_today-19,1000,5555,6888);
  insert into public.user_memberships(user_id,role,operator_role) values(v_first,'operator','admin'),(v_second,'operator','admin');
  insert into public.user_memberships(user_id,role,store_id) values(v_owner,'store_admin',v_store),(v_other_owner,'store_admin',v_exempt);
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_first,'verified','totp',now(),now()),(gen_random_uuid(),v_second,'verified','totp',now(),now());

  perform set_config('request.jwt.claims',(v_jwt||jsonb_build_object('sub',v_first))::text,true);
  set local role authenticated;
  begin
    perform public.set_platform_fees(v_commission,v_monthly,v_setup,v_old.trial_days,v_old.setup_block_days,v_effective-1);
    raise exception 'a tariff change had fewer than 30 days of notice';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.set_platform_fees(v_commission,v_monthly,v_setup,v_old.trial_days,v_old.setup_block_days,'infinity');
    raise exception 'a tariff was permanently pending without a usable date';
  exception when invalid_parameter_value then null;
  end;
  v_result:=public.set_platform_fees(v_commission,v_monthly,v_setup,v_old.trial_days,v_old.setup_block_days,v_effective);
  if v_result is distinct from 'awaiting_second' then raise exception 'the first admin did not request a future tariff: %',v_result; end if;
  select id into v_request from public.pending_financial_setting_approvals(0)
    where action='setting:tariffs' and requested_by_me and review_details->>'effective_on'=v_effective::text;
  reset role;
  if v_request is null or exists(select 1 from public.user_notifications where user_id=v_owner and event_type='fee.tariff_scheduled') then
    raise exception 'the pending decision is missing or notified stores before independent approval';
  end if;

  perform set_config('request.jwt.claims',(v_jwt||jsonb_build_object('sub',v_second))::text,true);
  set local role authenticated;
  v_result:=public.approve_financial_settings(v_request);
  if v_result is distinct from 'scheduled' then raise exception 'the second admin could not schedule the tariff: %',v_result; end if;
  reset role;
  if not exists(select 1 from public.platform_settings where singleton and
      (commission_rate_bps,monthly_fee_cents,setup_fee_cents)=(v_old.commission_rate_bps,v_old.monthly_fee_cents,v_old.setup_fee_cents))
    or (select count(*) from public.user_notifications n where n.user_id=v_owner and n.event_type='fee.tariff_scheduled'
      and n.store_id=v_store and n.details->>'effective_on'=v_effective::text and (n.details->>'monthly_from')::bigint=v_old.monthly_fee_cents
      and (n.details->>'monthly_to')::bigint=v_monthly)<>1
    or exists(select 1 from public.user_notifications where user_id=v_other_owner and event_type='fee.tariff_scheduled') then
    raise exception 'scheduling changed current tariffs, missed a qualified store, or alerted a store with unchanged overrides';
  end if;
  if private.apply_due_platform_tariff(v_effective-1) is distinct from 'empty' then
    raise exception 'future tariff was applied early';
  end if;
  if private.apply_due_platform_tariff(v_effective) is distinct from 'applied' then
    raise exception 'the scheduled tariff was not applied on the effective date';
  end if;
  if private.apply_due_platform_tariff(v_effective) is distinct from 'empty' then raise exception 'the same tariff applied twice'; end if;
  if (select monthly_fee_cents from private.platform_tariff_periods() where period @> (v_effective-1)) is distinct from v_old.monthly_fee_cents
    or (select monthly_fee_cents from private.platform_tariff_periods() where period @> v_effective) is distinct from v_monthly
    or (select setup_fee_cents from private.platform_tariff_periods() where period @> v_effective) is distinct from v_setup
    or (select commission_rate_bps from public.platform_settings where singleton) is distinct from v_commission then
    raise exception 'the tariff timeline did not preserve previous monthly and setup fees';
  end if;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  perform public.generate_monthly_fees();
  reset role;
  if (select amount_cents from public.store_fees where store_id=v_store and kind='monthly' and due_on=v_today-19) is distinct from v_old.monthly_fee_cents
    or (select amount_cents from public.store_fees where store_id=v_store and kind='setup' and due_on=v_today-19)
      is distinct from nullif(v_old.setup_fee_cents,0) then
    raise exception 'historical fee generation used the new tariff';
  end if;

  perform set_config('request.jwt.claims',(v_jwt||jsonb_build_object('sub',v_first))::text,true);
  set local role authenticated;
  select id into v_request from public.security_events where event_type='settings.changed'
    and details->'monthly_fee_cents'->>'para'=v_monthly::text;
  v_result:=public.revert_platform_settings(v_request,array['monthly_fee_cents']);
  if v_result is distinct from 'awaiting_second' then raise exception 'Desfazer bypassed scheduling or failed to request it: %',v_result; end if;
  select id into v_request from public.pending_financial_setting_approvals(0) where action='setting:revert' and requested_by_me;
  perform set_config('request.jwt.claims',(v_jwt||jsonb_build_object('sub',v_second))::text,true);
  v_result:=public.approve_financial_settings(v_request);
  if v_result is distinct from 'scheduled' then raise exception 'Desfazer did not schedule a future tariff: %',v_result; end if;
  reset role;
  insert into public.store_terms_pilot(store_id,enabled) values(v_store,true);
  if private.apply_due_platform_tariff(v_effective) is distinct from 'blocked' then raise exception 'tariff overwrote pilot terms'; end if;
  if (select monthly_fee_cents from public.platform_settings where singleton) is distinct from v_monthly
    or not exists(select 1 from public.user_notifications where user_id=v_owner and event_type='fee.tariff_blocked'
      and details->>'approval_id'=v_request::text) then
    raise exception 'a protected tariff mutated prices or the previous announcement was not corrected';
  end if;
end;
$$;

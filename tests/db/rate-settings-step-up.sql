do $$
declare
  v_admin uuid:=gen_random_uuid();
  v_reviewer uuid:=gen_random_uuid();
  v_store uuid:=gen_random_uuid();
  v_claims jsonb;
  v_statement text;
  v_updates text[];
  v_reviewer_claims jsonb;
  v_request uuid;
  v_result text;
  v_commission integer;
  v_date date:=(now() at time zone 'America/Sao_Paulo')::date+30;
begin
  select commission_rate_bps into v_commission from public.platform_settings where singleton;
  insert into auth.users(id,email) values(v_admin,v_admin||'@example.invalid'),(v_reviewer,v_reviewer||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_admin,'operator','admin'),(v_reviewer,'operator','admin');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_admin,'verified','totp',now(),now()),(gen_random_uuid(),v_reviewer,'verified','totp',now(),now());
  insert into public.stores(id,slug,name) values(v_store,'rate-mfa-'||v_store,'Loja QA');
  v_updates:=array[
    'select public.set_default_addon_rate(500)',
    'select public.set_default_payment_rates(600,200,300)',
    format('select public.set_platform_fees(1000,12900,10000,7,15,%L)',v_date),
    'select public.set_collection_policy(200,100,3,array[2,5])',
    format('select public.set_store_fees(%L,500,7900)',v_store),
    format('select public.set_store_fees_with_setup(%L,600,8100,4500)',v_store),
    'select public.set_agreement_max_discount(2500)',
    'select public.set_installment_limits(12,''{}'')'
  ];
  v_claims:=jsonb_build_object('role','authenticated','aal','aal2','sub',v_admin,
    'amr',jsonb_build_array(jsonb_build_object('method','mfa/totp','timestamp',floor(extract(epoch from now()))-301)));
  perform set_config('request.jwt.claims',v_claims::text,true);
  set local role authenticated;
  foreach v_statement in array v_updates loop
    begin
      execute v_statement;
      raise exception 'expired confirmation changed settings: %',v_statement;
    exception when invalid_authorization_specification then null;
    end;
  end loop;
  v_claims:=jsonb_set(v_claims,'{amr,0,timestamp}',to_jsonb(floor(extract(epoch from now()))));
  v_reviewer_claims:=v_claims||jsonb_build_object('sub',v_reviewer);
  foreach v_statement in array v_updates loop
    perform set_config('request.jwt.claims',v_claims::text,true);
    execute v_statement;
    for v_request in select id from public.pending_financial_setting_approvals(0) where requested_by_me loop
      perform set_config('request.jwt.claims',v_reviewer_claims::text,true);
      v_result:=public.approve_financial_settings(v_request);
      if v_result not in ('approved','scheduled') then
        raise exception 'recent second confirmation rejected %',v_statement;
      end if;
    end loop;
  end loop;
  reset role;
  if not exists(select 1 from public.platform_settings where singleton and default_addon_rate_bps=600
    and default_weekly_rate_bps=200 and default_fortnightly_rate_bps=300 and commission_rate_bps=v_commission
    and late_fee_bps=200 and late_interest_monthly_bps=100
    and agreement_max_discount_bps=2500 and max_installments=12)
    or not exists(select 1 from public.stores where id=v_store and commission_rate_bps=600 and monthly_fee_cents=8100 and setup_fee_cents=4500)
    or not exists(select 1 from private.platform_tariff_releases r where r.effective_on=v_date and r.applied_at is null
      and (r.next_values->>'commission_rate_bps')::int=1000 and (r.next_values->>'monthly_fee_cents')::int=12900) then
    raise exception 'recent confirmations did not allow changes to rates and installment policy';
  end if;
end;
$$;

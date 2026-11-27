-- requires: store-delivery-isolation.sql

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_owner uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_other_store uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_other_owner uuid:=current_setting('qa.delivery.user_b')::uuid;
  v_staff uuid:=gen_random_uuid();
  v_month timestamp:=date_trunc('month',now() at time zone 'America/Sao_Paulo');
  v_report record;
begin
  insert into auth.users(id,email) values(v_staff,v_staff||'@example.test');
  insert into public.user_memberships(user_id,store_id,role,staff_profile)
    values(v_staff,v_store,'store_staff','gerente');
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
    select gen_random_uuid(),id,'verified','totp',now(),now() from unnest(array[v_owner,v_other_owner,v_staff]) as u(id);
  insert into private.api_request_buckets(kind,subject,bucket_started,hits) values
    ('unit',v_store||':live',(v_month-interval '1 day') at time zone 'America/Sao_Paulo',99),
    ('unit',v_store||':live',v_month at time zone 'America/Sao_Paulo',21),
    ('unit',v_store||':live',(v_month+interval '1 day') at time zone 'America/Sao_Paulo',3),
    ('unit',v_store||':live',(v_month+interval '1 month') at time zone 'America/Sao_Paulo',99),
    ('unit',v_store||':test',v_month at time zone 'America/Sao_Paulo',7),
    ('origin',v_store||':live:'||repeat('a',64),v_month at time zone 'America/Sao_Paulo',11),
    ('unit',v_other_store||':live',v_month at time zone 'America/Sao_Paulo',43);

  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  set local role authenticated;
  select * into strict v_report from public.get_store_api_monthly_usage(v_store);
  if (v_report.month_start,v_report.live_requests,v_report.test_requests) is distinct from (v_month::date,24::bigint,7::bigint) then
    raise exception 'monthly usage count crossed an environment or a period boundary';
  end if;
  begin
    perform public.get_store_api_monthly_usage(v_other_store);
    raise exception 'monthly usage allowed a unit other than the active one';
  exception when insufficient_privilege then null; end;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_staff,'role','authenticated','aal','aal2')::text,true);
  begin
    perform public.get_store_api_monthly_usage(v_store);
    raise exception 'monthly usage allowed store staff';
  exception when insufficient_privilege then null; end;

  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other_store)::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_other_owner,'role','authenticated','aal','aal2')::text,true);
  select * into strict v_report from public.get_store_api_monthly_usage(v_other_store);
  if (v_report.live_requests,v_report.test_requests) is distinct from (43::bigint,0::bigint) then
    raise exception 'monthly usage crossed a store boundary or returned null for no usage';
  end if;
  reset role;

  if has_function_privilege('anon','public.get_store_api_monthly_usage(uuid)','EXECUTE')
    or has_table_privilege('authenticated','private.api_request_buckets','SELECT') then
    raise exception 'monthly usage exposes anonymous or direct access';
  end if;
end;
$$;

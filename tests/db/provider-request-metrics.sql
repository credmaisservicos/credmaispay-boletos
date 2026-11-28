-- requires: store-delivery-isolation.sql

do $$
declare
  v_owner uuid := current_setting('qa.delivery.user_a')::uuid;
  v_operator uuid := gen_random_uuid();
  v_hour timestamptz := date_trunc('hour', now(), 'UTC');
  v_row public.provider_request_metrics%rowtype;
begin
  insert into auth.users(id,email) values(v_operator,v_operator||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_operator,'operator','admin');
  insert into public.provider_request_metrics values ('asaas', v_hour - interval '15 days', 1, 0, 5, 5);
  insert into public.provider_request_metrics values ('resend', v_hour - interval '15 days', 1, 0, 5, 5);

  set local role service_role;
  perform public.record_provider_request('asaas', now(), 65, true);
  perform public.record_provider_request('asaas', now(), 210, false);
  perform public.record_provider_request('asaas', now() - interval '1 hour', 17, false);
  perform public.record_provider_request('openai', now(), 35, true);
  begin
    perform public.record_provider_request('unknown', now(), 10, true);
    raise exception 'unknown provider was accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.record_provider_request('asaas', now(), -1, true);
    raise exception 'negative duration was accepted';
  exception when invalid_parameter_value then null;
  end;
  reset role;

  if exists (select from public.provider_request_metrics where provider='asaas' and hour_start=v_hour-interval '15 days')
    or not exists (select from public.provider_request_metrics where provider='resend' and hour_start=v_hour-interval '15 days') then
    raise exception 'provider-specific retention is incorrect';
  end if;

  set local role authenticated;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  if exists (select from public.provider_request_metrics) then
    raise exception 'store can read system provider metrics';
  end if;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_operator,'aal','aal2')::text,true);
  select * into strict v_row from public.provider_request_metrics where provider='asaas' and hour_start=v_hour;
  if (v_row.request_count, v_row.failure_count, v_row.total_ms, v_row.max_ms) is distinct from (2::bigint, 1::bigint, 275::bigint, 210)
    or not exists (select from public.provider_request_metrics where provider='asaas' and hour_start=v_hour-interval '1 hour' and request_count=1 and failure_count=1)
    or not exists (select from public.provider_request_metrics where provider='openai' and hour_start=v_hour and request_count=1 and failure_count=0) then
    raise exception 'provider or hourly aggregates are incorrect';
  end if;
  begin
    perform public.record_provider_request('asaas', now(), 1, true);
    raise exception 'operator can modify provider metrics';
  exception when insufficient_privilege then null;
  end;
  reset role;

  if has_function_privilege('anon', 'public.record_provider_request(text,timestamptz,integer,boolean)', 'execute')
    or has_table_privilege('anon','public.provider_request_metrics','select') then
    raise exception 'anonymous can access provider metrics';
  end if;
end $$;

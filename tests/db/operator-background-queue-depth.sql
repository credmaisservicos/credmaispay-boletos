-- requires: store-delivery-isolation.sql

do $$
declare
  v_unit uuid := current_setting('qa.delivery.store_a')::uuid;
  v_owner uuid := current_setting('qa.delivery.user_a')::uuid;
  v_operator uuid := gen_random_uuid();
  v_import uuid := gen_random_uuid();
  v_endpoint uuid := gen_random_uuid();
  v_disabled_endpoint uuid := gen_random_uuid();
  v_secret_box text := 'v1.' || repeat('a',16) || '.' || repeat('b',86) || '.' || repeat('c',22);
begin
  insert into auth.users(id,email) values(v_operator,v_operator||'@example.invalid');
  insert into public.user_memberships(user_id,role,operator_role) values(v_operator,'operator','admin');
  insert into public.import_jobs(id,store_id,kind,origin,status,created_by,queued_at) values
    (v_import,v_unit,'products','spreadsheet','running',v_owner,now()),
    (gen_random_uuid(),v_unit,'products','spreadsheet','running',v_owner,null),
    (gen_random_uuid(),v_unit,'products','spreadsheet','completed',v_owner,now()),
    (gen_random_uuid(),v_unit,'products','spreadsheet','staged',v_owner,null);
  insert into public.import_jobs(store_id,kind,origin,status,created_by,queued_at,parent_job_id,batch_offset,batch_fingerprint,total_rows)
    values(v_unit,'products','spreadsheet','running',v_owner,now(),v_import,0,decode(repeat('ab',32),'hex'),1);

  insert into private.store_webhook_endpoints(id,store_id,endpoint_url,secret_box,disabled_at) values
    (v_endpoint,v_unit,'https://active.example.invalid',v_secret_box,null),
    (v_disabled_endpoint,v_unit,'https://disabled.example.invalid',v_secret_box,now());
  insert into private.store_webhook_deliveries(id,endpoint_id,store_id,event_type,event,status,expires_at,next_attempt_at,lease_id,lease_until) values
    (gen_random_uuid(),v_endpoint,v_unit,'parcela.paga','{}','pending',now()+interval '2 hours',now()+interval '15 minutes',null,null),
    (gen_random_uuid(),v_endpoint,v_unit,'parcela.paga','{}','sending',now()+interval '2 hours',now(),gen_random_uuid(),now()+interval '1 minute'),
    (gen_random_uuid(),v_endpoint,v_unit,'parcela.paga','{}','pending',now()-interval '1 second',now(),null,null),
    (gen_random_uuid(),v_disabled_endpoint,v_unit,'parcela.paga','{}','pending',now()+interval '2 hours',now(),null,null),
    (gen_random_uuid(),v_endpoint,v_unit,'parcela.paga','{}','failed',now()+interval '2 hours',now(),null,null);

  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text,true);
  set local role authenticated;
  begin
    perform public.system_health();
    raise exception 'a store was able to read platform queue depth';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',v_operator,'aal','aal2')::text,true);
  if (select item_count from public.system_health() where check_key='imports_pending') is distinct from 1::bigint
    or (select item_count from public.system_health() where check_key='store_webhooks_pending') is distinct from 2::bigint
    or not exists(select 1 from public.system_health() where check_key='payouts_failed') then
    raise exception 'operator queue counts are incorrect or existing health checks were lost';
  end if;
  reset role;

  update public.import_jobs set status='completed' where id=v_import;
  update private.store_webhook_endpoints set disabled_at=now() where id=v_endpoint;
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if (select item_count from public.system_health() where check_key='imports_pending') is distinct from 0::bigint
    or (select item_count from public.system_health() where check_key='store_webhooks_pending') is distinct from 0::bigint then
    raise exception 'service job lost health access or an empty queue was omitted';
  end if;
  reset role;
end $$;

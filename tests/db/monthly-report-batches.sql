insert into public.stores(name, slug, active, billing_start_on)
select 'Monthly scale unit ' || n, 'monthly-scale-unit-' || n, true, current_date + 30 from generate_series(1,3001) n;
insert into public.stores(name, slug, active, billing_start_on) values
  ('Excluded QA unit', 'loja-teste-qa-monthly-scale', true, current_date + 30),
  ('Inactive unit', 'monthly-scale-inactive', false, current_date + 30);
insert into public.pre_applications(store_id, full_name, cpf, phone, consent_at, created_at)
select id, 'Synthetic monthly applicant', '52998224725', '11900000000', now(), '2043-07-15 18:00:00+00'
from public.stores where slug like 'monthly-scale-%' or slug = 'loja-teste-qa-monthly-scale';

insert into auth.users(id,email) values
  ('20000000-0000-4000-9000-000000000001','monthly-scope@example.invalid'),
  ('20000000-0000-4000-9000-000000000002','monthly-other@example.invalid'),
  ('20000000-0000-4000-9000-000000000003','qa-monthly@example.com');
insert into public.user_memberships(user_id,store_id,role)
select '20000000-0000-4000-9000-000000000001'::uuid,id,'store_admin' from public.stores where slug = 'monthly-scale-unit-3001'
union all select '20000000-0000-4000-9000-000000000002'::uuid,id,'store_admin' from public.stores where slug = 'monthly-scale-unit-1'
union all select '20000000-0000-4000-9000-000000000003'::uuid,id,'store_admin' from public.stores where slug = 'monthly-scale-unit-3001';

select set_config('request.jwt.claims','{"role":"service_role"}',true);
do $$
declare
  v_month date := '2043-07-01';
  v_store uuid := (select id from public.stores where slug = 'monthly-scale-unit-3001');
  v_batch uuid[];
  v_next uuid[];
  v_target record;
  v_before bigint := (select item_count from public.system_health() where check_key='monthly_reports_pending');
begin
  if v_before is null then raise exception 'monthly report health metric is missing'; end if;
  if has_function_privilege('anon','public.claim_monthly_report_batch(date,integer)','execute') then raise exception 'anonymous can reserve reports'; end if;
  if (public.store_month_summary(null, v_month)->>'forms')::int <> 3001 then raise exception 'platform summary cut off at 1000 or included a test unit'; end if;
  if (public.store_month_summary(v_store, v_month)->>'forms')::int <> 1 then raise exception 'store summary lost isolation'; end if;

  select array_agg(delivery_id) into v_batch from public.claim_monthly_report_batch(v_month, 8);
  if cardinality(v_batch) is distinct from 8 then raise exception 'unexpected monthly batch size'; end if;
  if (select item_count from public.system_health() where check_key='monthly_reports_pending') is distinct from v_before+2994 then
    raise exception 'operator health did not count the remaining eligible monthly reports beyond the reservation limit';
  end if;
  if has_table_privilege('anon','private.monthly_report_queue_candidates','select')
    or has_table_privilege('authenticated','private.monthly_report_queue_candidates','select')
    or has_table_privilege('service_role','private.monthly_report_queue_candidates','select') then
    raise exception 'monthly report candidate detail is accessible outside the controlled functions';
  end if;
  if (select count(*) from public.operational_deliveries where kind = 'monthly' and report_month = v_month and (scope = 'operator' or store_id in (select id from public.stores where slug like 'monthly-scale-unit-%'))) <> 3002 then
    raise exception 'not all units were enqueued';
  end if;
  select array_agg(delivery_id) into v_next from public.claim_monthly_report_batch(v_month, 8);
  if cardinality(v_next) is distinct from 8 or v_batch && v_next then raise exception 'repeat claim reused an active reservation'; end if;
  update public.operational_deliveries set status = 'failed', retry_after = now() - interval '1 hour', attempts = 1
    where kind = 'monthly' and report_month = v_month and store_id = v_store;
  select * into v_target from public.claim_monthly_report_batch(null, 1);
  if v_target.payload->>'store_id' is distinct from v_store::text or v_target.payload->'emails' is distinct from '["monthly-scope@example.invalid"]'::jsonb then
    raise exception 'retry or recipient isolation failed';
  end if;
end $$;

-- requires: store-modules.sql

do $$
declare
  v_store uuid:=current_setting('qa.sm.store_a')::uuid;
  v_other uuid:=current_setting('qa.sm.store_b')::uuid;
  v_owner uuid:=current_setting('qa.sm.user_a')::uuid;
  v_other_owner uuid:=current_setting('qa.sm.user_b')::uuid;
  v_operator uuid:=current_setting('qa.sm.operator')::uuid;
  v_early uuid:=gen_random_uuid();
  v_late uuid:=gen_random_uuid();
  v_cron uuid:=gen_random_uuid();
  v_withdrawn uuid:=gen_random_uuid();
  v_mature uuid:=gen_random_uuid();
  v_disabled uuid:=gen_random_uuid();
  v_future_other uuid:=gen_random_uuid();
  v_stale uuid:=gen_random_uuid();
  v_due date:=(now() at time zone 'America/Sao_Paulo')::date+14;
  v_clock timestamptz:=clock_timestamp();
  v_late_due timestamptz:=v_clock-interval '1 millisecond';
  v_cron_due timestamptz:=v_clock-interval '2 milliseconds';
  v_mature_due timestamptz:=v_clock-interval '3 milliseconds';
  v_own_claims text:=jsonb_build_object('role','authenticated','sub',v_owner,'aal','aal2')::text;
  v_other_claims text:=jsonb_build_object('role','authenticated','sub',v_other_owner,'aal','aal2')::text;
  v_admin_claims text:=jsonb_build_object('role','authenticated','sub',v_operator,'aal','aal2','amr',
    jsonb_build_array(jsonb_build_object('method','mfa/phone','timestamp',floor(extract(epoch from now()))::bigint)))::text;
  v_report jsonb;
begin
  if (select state from public.feature_flags where key='metricas_de_uso') is distinct from 'off'
    or exists(select 1 from private.product_draft_deadlines) then raise exception 'metrics started enabled or backfilled'; end if;
  insert into auth.mfa_factors(id,user_id,status,factor_type,created_at,updated_at)
  values(gen_random_uuid(),v_operator,'verified','totp',now(),now());
  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims',v_admin_claims,true);
  set local role authenticated;
  perform public.operator_set_feature_flag('metricas_de_uso','pilot',array[v_store],0);
  reset role;

  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  perform set_config('request.jwt.claims',v_own_claims,true);
  set local role authenticated;
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,
    proposed_installment_cents,proposed_first_due_on,created_by,consent_at,created_at)
  select id,gen_random_uuid(),v_store,current_setting('qa.sm.customer_a')::uuid,10000,1,10000,v_due,v_owner,now(),now()-interval '14 days'
  from unnest(array[v_early,v_late,v_cron,v_withdrawn,v_mature,v_stale]) a(id);
  reset role;
  if (select count(*) from private.product_draft_deadlines where store_id=v_store)<>6
    or exists(select 1 from private.product_draft_deadlines d where d.store_id=v_store and not exists (
      select 1 from private.product_events e where e.store_id=v_store and e.event='application.started'
        and d.due_at=e.occurred_at+interval '24 hours')) then
    raise exception 'draft deadline did not use the measured server event time';
  end if;

  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other)::text,true);
  perform set_config('request.jwt.claims',v_other_claims,true);
  set local role authenticated;
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,
    proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_disabled,gen_random_uuid(),v_other,current_setting('qa.sm.customer_b')::uuid,10000,1,10000,v_due,v_other_owner,now());
  begin
    perform public.capture_product_draft_abandonments();
    raise exception 'a store could run the system job';
  exception when insufficient_privilege then null; end;
  reset role;
  if exists(select 1 from private.product_draft_deadlines where store_id=v_other) then raise exception 'excluded unit tracked'; end if;

  update private.product_draft_deadlines d set due_at=x.due_at from (
    values(v_late,v_late_due),(v_cron,v_cron_due),(v_mature,v_mature_due),(v_stale,v_clock-interval '14 months')
  ) x(id,due_at) where x.id=d.application_id;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  perform set_config('request.jwt.claims',v_own_claims,true);
  -- Reproduce the canonical status transition without preparing files for each time-boundary case.
  update public.applications set status='submitted',submitted_at=now() where id in (v_early,v_late);
  if exists(select 1 from private.product_draft_deadlines where application_id in (v_early,v_late))
    or (select count(*) from private.product_events where store_id=v_store and event='application.abandoned')<>1
    or not exists(select 1 from private.product_events where store_id=v_store and event='application.abandoned'
      and occurred_at=v_late_due and panel='loja' and actor_role='system' and properties='{}'::jsonb) then
    raise exception 'early and late first sends produced incorrect events';
  end if;

  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims',v_admin_claims,true);
  set local role authenticated;
  perform public.operator_set_feature_flag('metricas_de_uso','pilot',array[v_store,v_other],1);
  reset role;
  if not exists(select 1 from private.product_draft_deadlines where application_id=v_withdrawn)
    or exists(select 1 from private.product_draft_deadlines where application_id=v_disabled) then
    raise exception 'adding a unit canceled another unit or reconstructed old drafts';
  end if;

  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other)::text,true);
  perform set_config('request.jwt.claims',v_other_claims,true);
  set local role authenticated;
  insert into public.applications(id,request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,
    proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  values(v_future_other,gen_random_uuid(),v_other,current_setting('qa.sm.customer_b')::uuid,10000,1,10000,v_due,v_other_owner,now());
  reset role;

  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims',v_admin_claims,true);
  set local role authenticated;
  perform public.operator_set_feature_flag('metricas_de_uso','pilot',array[v_other],2);
  perform public.operator_set_feature_flag('metricas_de_uso','off','{}'::uuid[],3);
  perform public.operator_set_feature_flag('metricas_de_uso','on','{}'::uuid[],4);
  reset role;
  if exists(select 1 from private.product_draft_deadlines where application_id in (v_withdrawn,v_disabled,v_future_other))
    or not exists(select 1 from private.product_draft_deadlines where application_id=v_mature) then
    raise exception 'withdrawal, pause or reactivation mishandled previously measured drafts';
  end if;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.capture_product_draft_abandonments()<>2 or public.capture_product_draft_abandonments()<>0 then
    raise exception 'worker did not process matured deadlines exactly once or discard expired markers';
  end if;
  reset role;
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  perform set_config('request.jwt.claims',v_own_claims,true);
  update public.applications set status='submitted',submitted_at=now() where id=v_cron;
  if exists(select 1 from private.product_draft_deadlines)
    or (select count(*) from private.product_events where store_id=v_store and event='application.abandoned')<>3
    or not exists(select 1 from private.product_events where store_id=v_store and event='application.abandoned' and occurred_at=v_mature_due)
    or not exists(select 1 from private.product_events where store_id=v_store and event='application.abandoned' and occurred_at=v_cron_due)
    or exists(select 1 from private.product_events where event='application.abandoned' and (properties<>'{}'::jsonb or store_id=v_other)) then
    raise exception 'late cron or late submit changed chronology or duplicated an event';
  end if;

  set local role authenticated;
  insert into public.applications(request_key,store_id,customer_id,proposed_sale_amount_cents,proposed_installment_count,
    proposed_installment_cents,proposed_first_due_on,created_by,consent_at)
  select gen_random_uuid(),v_store,current_setting('qa.sm.customer_a')::uuid,10000,1,10000,v_due,v_owner,now()
  from generate_series(1,501);
  reset role;
  update private.product_draft_deadlines set due_at=v_cron_due where store_id=v_store;
  perform set_config('request.headers','{}',true);
  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  if public.capture_product_draft_abandonments()<>500 or public.capture_product_draft_abandonments()<>1
    or public.capture_product_draft_abandonments()<>0 then raise exception 'batch limits or draining were wrong'; end if;
  reset role;

  perform set_config('request.jwt.claims',v_admin_claims,true);
  set local role authenticated;
  v_report:=public.operator_product_usage((v_clock at time zone 'America/Sao_Paulo')::date-1,
    (v_clock at time zone 'America/Sao_Paulo')::date,v_store);
  if v_report->'counts'->>'application.abandoned' is distinct from '504' then
    raise exception 'use of product report omitted the abandonment count';
  end if;
  reset role;

  if has_table_privilege('authenticated','private.product_draft_deadlines','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('service_role','private.product_draft_deadlines','SELECT,INSERT,UPDATE,DELETE')
    or has_function_privilege('anon','public.capture_product_draft_abandonments()','EXECUTE')
    or has_function_privilege('authenticated','private.resolve_product_draft_deadline(uuid,timestamptz)','EXECUTE') then
    raise exception 'draft markers or the resolver became accessible outside the trusted flow';
  end if;
end;
$$;

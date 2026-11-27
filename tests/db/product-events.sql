-- requires: store-delivery-isolation.sql

reset role;
update public.feature_flags set state='pilot' where key='metricas_de_uso';
insert into public.feature_flag_stores(flag_key,store_id) values ('metricas_de_uso',current_setting('qa.delivery.store_a')::uuid);

do $$
declare
  v_store uuid:=current_setting('qa.delivery.store_a')::uuid;
  v_other uuid:=current_setting('qa.delivery.store_b')::uuid;
  v_owner uuid:=current_setting('qa.delivery.user_a')::uuid;
  v_other_owner uuid:=current_setting('qa.delivery.user_b')::uuid;
  v_job uuid;
  v_this_month date:=date_trunc('month',now() at time zone 'UTC')::date;
  v_old date:=(v_this_month-interval '13 months')::date;
  v_name text:='product_events_'||to_char(v_old,'YYYYMM');
  v_cleanup integer;
begin
  execute format('create table private.%I partition of private.product_events for values from (%L) to (%L)',v_name,
    v_old||' 00:00:00+00',((v_old+interval '1 month')::date)||' 00:00:00+00');
  insert into private.product_events(occurred_at,event,panel,store_id,actor_role,properties)
  values(v_old+interval '5 days','import.started','loja',v_store,'store_admin','{"kind":"products","origin":"spreadsheet"}');

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_owner,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_store)::text,true);
  set local role authenticated;
  v_job:=public.preview_store_product_import('[{"name":"Produto QA","sku":"QA-EVENT","price_cents":1300},{}]','fill_missing','spreadsheet');
  perform public.apply_store_product_import(v_job);
  perform public.apply_store_product_import(v_job);
  begin
    perform public.maintain_product_event_partitions();
    raise exception 'store could change partitions';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_other_owner,'role','authenticated','aal','aal2')::text,true);
  perform set_config('request.headers',jsonb_build_object('x-active-store',v_other)::text,true);
  set local role authenticated;
  perform public.preview_store_product_import('[{"name":"Produto fora de piloto","price_cents":1300}]','fill_missing','spreadsheet');
  reset role;

  if (select count(*) from private.product_events where occurred_at>=v_this_month::timestamp at time zone 'UTC'
      and store_id=v_store and properties='{"kind":"products","origin":"spreadsheet"}'::jsonb
      and event in ('import.started','import.completed','import.with_errors') and actor_role='store_admin')<>3
    or exists (select 1 from private.product_events where store_id=v_other) then
    raise exception 'pilot capture, retry or projection did not match';
  end if;
  begin
    insert into private.product_events(event,panel,store_id,actor_role,properties)
    values('import.started','loja',v_store,'store_admin','{"kind":"products","origin":"spreadsheet","cpf":"00000000000"}');
    raise exception 'free-form analytics data accepted';
  exception when check_violation then null; end;
  if has_table_privilege('anon','private.product_events','select') or has_table_privilege('authenticated','private.product_events','insert') then
    raise exception 'browser roles gained direct access to analytics';
  end if;

  perform set_config('request.jwt.claims','{"role":"service_role"}',true);
  set local role service_role;
  v_cleanup:=public.maintain_product_event_partitions();
  reset role;
  if v_cleanup<>1 or to_regclass('private.'||v_name) is not null
    or (select count(*) from private.product_events where store_id=v_store)<>3 then raise exception 'retention removed the wrong periods'; end if;
end;
$$;

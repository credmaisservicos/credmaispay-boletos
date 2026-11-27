-- requires: store-agenda.sql
-- requires: operator-task-queue.sql

reset role;
update public.user_memberships set operator_role='admin' where user_id=current_setting('qa.tq.c')::uuid;
update public.feature_flags set state='pilot' where key='metricas_de_uso';
insert into public.feature_flag_stores(flag_key,store_id) values ('metricas_de_uso',current_setting('qa.ag.store')::uuid);

do $$
declare
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_store uuid:=current_setting('qa.ag.store')::uuid;
  v_other uuid:=current_setting('qa.ag.other_store')::uuid;
  v_report jsonb;
begin
  insert into private.product_events(event,panel,store_id,actor_role,properties) values
    ('import.started','loja',v_store,'store_admin','{"kind":"products","origin":"json"}'),
    ('analysis.decided','operador',v_store,'operator','{"outcome":"approved","duration_minutes":10}'),
    ('analysis.decided','operador',v_store,'operator','{"outcome":"rejected","duration_minutes":32}'),
    ('analysis.decided','operador',v_store,'operator','{"outcome":"needs_information"}'),
    ('analysis.decided','operador',v_other,'operator','{"outcome":"approved","duration_minutes":100}');

  set local role authenticated;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.tq.a'),'aal','aal2')::text,true);
  begin
    perform public.operator_product_usage(v_today,v_today,v_store);
    raise exception 'analyst could read product usage totals';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claims',jsonb_build_object('sub',current_setting('qa.tq.c'),'aal','aal2')::text,true);
  begin
    perform public.operator_product_usage(v_today-90,v_today,v_store);
    raise exception 'usage accepted more than 90 days';
  exception when invalid_parameter_value then null; end;

  v_report:=public.operator_product_usage(v_today,v_today,v_store);
  if v_report->'counts' is distinct from '{"import.started":1,"analysis.decided":3}'::jsonb
    or v_report->'timings'->'analysis.decided' is distinct from '{"samples":2,"p50":10,"p90":32}'::jsonb
    or v_report->'adoption' is distinct from '{"rollout":"pilot","enabled_units":1,"events_units":1}'::jsonb then
    raise exception 'unit, counts, rollout or samples are inaccurate: %',v_report;
  end if;
  v_report:=public.operator_product_usage(v_today,v_today,null);
  if v_report->'adoption'->>'events_units' is distinct from '2'
    or v_report->'timings'->'analysis.decided'->>'p90' is distinct from '100' then raise exception 'global aggregates incorrect'; end if;
  reset role;
end;
$$;

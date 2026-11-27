create index product_events_period_idx on private.product_events(occurred_at);
create index sale_contracts_usage_period_idx on public.sale_contracts(created_at,store_id);

create function public.operator_product_usage(p_from date,p_to date,p_store_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
  v_start timestamptz;
  v_end timestamptz;
  v_inactive_since timestamptz;
  v_result jsonb;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator admin required' using errcode='42501'; end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
    or p_from>p_to or p_from<v_today-399 or p_to>v_today or p_to-p_from>89 then
    raise exception 'invalid usage period' using errcode='22023';
  end if;
  v_start:=p_from::timestamp at time zone 'America/Sao_Paulo';
  v_end:=(p_to+1)::timestamp at time zone 'America/Sao_Paulo';
  v_inactive_since:=(p_to-13)::timestamp at time zone 'America/Sao_Paulo';

  with events as materialized (
    select e.event,e.store_id,case when e.properties ? 'duration_minutes' then (e.properties->>'duration_minutes')::integer end as minutes
    from private.product_events e
    where e.occurred_at>=v_start and e.occurred_at<v_end and (p_store_id is null or e.store_id=p_store_id)
  ), counters as (
    select event,count(*) as total from events group by event
  ), timers as (
    select event,count(*) as samples,percentile_disc(0.50) within group (order by minutes) as p50,
      percentile_disc(0.90) within group (order by minutes) as p90
    from events where minutes is not null and event in ('analysis.decided','contract.accepted') group by event
  ), units as materialized (
    select s.id from public.stores s where s.active and s.created_at<v_end and (p_store_id is null or s.id=p_store_id)
  ), contract_counts as (
    select count(*) as offered,count(*) filter (where c.status='accepted' and c.accepted_at<v_end) as accepted
    from public.sale_contracts c join public.sales s on s.id=c.sale_id and s.store_id=c.store_id
    where c.created_at>=v_start and c.created_at<v_end and s.status<>'cancelled'
    and (p_store_id is null or c.store_id=p_store_id)
  ), adoption as (
    select f.state as rollout,
      (select count(*) from units u where f.state='on' or (f.state='pilot' and exists (
        select 1 from public.feature_flag_stores fs where fs.flag_key=f.key and fs.store_id=u.id
      ))) as enabled_units,
      (select count(distinct e.store_id) from events e) as events_units
    from public.feature_flags f where f.key='metricas_de_uso'
  )
  select jsonb_build_object(
    'counts',coalesce((select jsonb_object_agg(event,total) from counters),'{}'::jsonb),
    'timings',coalesce((select jsonb_object_agg(event,jsonb_build_object('samples',samples,'p50',p50,'p90',p90)) from timers),'{}'::jsonb),
    'contract_counts',(select to_jsonb(c) from contract_counts c),
    'adoption',(select to_jsonb(a) from adoption a),
    'inactive_units',(select count(*) from units u where not exists (
      select 1 from public.sales s where s.store_id=u.id and s.status<>'cancelled'
      and s.created_at>=v_inactive_since and s.created_at<v_end
    ))
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.operator_product_usage(date,date,uuid) from public,anon,authenticated,service_role;
grant execute on function public.operator_product_usage(date,date,uuid) to authenticated;
notify pgrst,'reload schema';

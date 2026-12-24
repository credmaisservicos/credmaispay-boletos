CREATE OR REPLACE FUNCTION public.operator_portfolio_roll_rate(p_store_id uuid, p_segment text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_month date:=date_trunc('month',now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_segment is not null and p_segment !~ '^[a-z0-9_-]{1,40}$' then raise exception 'invalid portfolio segment' using errcode='22023'; end if;
  return (
    with pairs as (
      select (v_month-make_interval(months=>k+1))::date previous_month,(v_month-make_interval(months=>k))::date next_month from generate_series(0,10) k
    ), units as materialized (
      select m.previous_month,m.next_month,p.store_id from pairs m
      join private.operator_roll_snapshots p on p.month_start=m.previous_month
      join private.operator_roll_snapshots n on n.store_id=p.store_id and n.month_start=m.next_month
      where (p_store_id is null or p.store_id=p_store_id) and (p_segment is null or p.segment=p_segment)
    ), transitions as (
      select u.previous_month,p.bucket source_bucket,coalesce(n.bucket,6) destination_bucket,count(*) item_count,sum(p.amount_cents) opening_cents
      from units u join private.operator_roll_items p on p.store_id=u.store_id and p.month_start=u.previous_month
      left join private.operator_roll_items n on n.store_id=u.store_id and n.month_start=u.next_month and n.item_kind=p.item_kind and n.item_id=p.item_id
      group by u.previous_month,p.bucket,coalesce(n.bucket,6)
    ) select jsonb_build_object('months',jsonb_agg(jsonb_build_object('previous_month',m.previous_month,'next_month',m.next_month,
      'unit_count',(select count(*) from units u where u.previous_month=m.previous_month),
      'transitions',coalesce((select jsonb_agg((to_jsonb(t)-'previous_month') order by t.source_bucket,t.destination_bucket)
        from transitions t where t.previous_month=m.previous_month),'[]'::jsonb)) order by m.next_month desc)) from pairs m
  );
end;
$_$;

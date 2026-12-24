CREATE OR REPLACE FUNCTION public.operator_portfolio_report(p_store_id uuid, p_segment text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_policy private.operator_provision_versions;
  v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_segment is not null and p_segment !~ '^[a-z0-9_-]{1,40}$' then raise exception 'invalid portfolio segment' using errcode='22023'; end if;
  select * into strict v_policy from private.operator_provision_versions order by version desc limit 1;
  return (
    with stores as materialized (
      select id,name from public.stores s where (p_store_id is null or s.id=p_store_id) and (p_segment is null or s.segment=p_segment)
    ), items as materialized (
      select x.store_id,x.amount_cents,private.operator_portfolio_bucket(v_today-x.due_on) bucket
      from private.operator_portfolio_items(array(select id from stores)) x
    ), aging as (
      select st.id store_id,st.name store_name,coalesce(sum(i.amount_cents) filter(where i.bucket=0),0) current_cents,
        coalesce(sum(i.amount_cents) filter(where i.bucket=1),0) d1_30_cents,coalesce(sum(i.amount_cents) filter(where i.bucket=2),0) d31_60_cents,
        coalesce(sum(i.amount_cents) filter(where i.bucket=3),0) d61_90_cents,coalesce(sum(i.amount_cents) filter(where i.bucket>=4),0) d90_plus_cents,
        count(*) filter(where i.bucket>0) overdue_count
      from stores st left join items i on i.store_id=st.id group by st.id,st.name
    ), amounts as (
      select b.bucket,count(i.bucket) item_count,coalesce(sum(i.amount_cents),0) amount_cents from generate_series(1,5) b(bucket)
      left join items i on i.bucket=b.bucket group by b.bucket
    ), buckets as (
      select a.*,v_policy.rates_bps[a.bucket] rate_bps,round(a.amount_cents*v_policy.rates_bps[a.bucket]/10000)::bigint provision_cents from amounts a
    ) select jsonb_build_object('as_of',v_today,'policy',to_jsonb(v_policy)-'changed_by',
      'aging',coalesce((select jsonb_agg(to_jsonb(a) order by a.store_name,a.store_id) from aging a),'[]'::jsonb),
      'buckets',(select jsonb_agg(to_jsonb(b) order by b.bucket) from buckets b),
      'history',(select jsonb_agg(to_jsonb(h)-'changed_by' order by h.version desc) from private.operator_provision_versions h))
  );
end;
$_$;

CREATE OR REPLACE FUNCTION public.store_payout_credit_page(p_day date, p_page integer DEFAULT 1) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_from timestamptz;
  v_to timestamptz;
  v_result jsonb;
begin
  if v_store is null or not (select private.store_can('repasses_ler'))
    or coalesce(public.store_billing_block(v_store),true) then
    raise exception 'payout access required' using errcode = '42501';
  end if;
  if p_day is null or not isfinite(p_day) or p_day not between date '0001-01-01' and date '9999-12-31'
    or p_page is null or p_page not between 1 and 100000 then
    raise exception 'invalid payout credit page' using errcode = '22023';
  end if;
  v_from := p_day::timestamp at time zone 'America/Sao_Paulo';
  v_to := (p_day+1)::timestamp at time zone 'America/Sao_Paulo';
  with credits as materialized (
    select p.id,p.sale_id,p.amount_cents,p.completed_at from public.store_payouts p
    where p.store_id=v_store and p.status='completed' and p.completed_at>=v_from and p.completed_at<v_to
  ), totals as (
    select count(*) as count, coalesce(sum(c.amount_cents),0) as cents,
      least(p_page,greatest(1,ceil(count(*)/10.0)))::integer as page from credits c
  ), visible as (
    select c.* from credits c order by c.completed_at,c.id
    offset (select (t.page-1)*10 from totals t) limit 10
  )
  select jsonb_build_object('count',t.count,'cents',t.cents,'page',t.page,
    'rows',coalesce((select jsonb_agg((to_jsonb(v)-'sale_id') || jsonb_build_object('application_id',s.application_id) order by v.completed_at,v.id)
      from visible v left join public.sales s on s.store_id=v_store and s.id=v.sale_id),'[]'::jsonb))
  into v_result from totals t;
  return v_result;
end;
$$;

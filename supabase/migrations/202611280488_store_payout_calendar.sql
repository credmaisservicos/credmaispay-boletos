create function public.store_payout_calendar(p_month date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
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
  if p_month is null or not isfinite(p_month) or extract(day from p_month)<>1
    or p_month not between date '0001-01-01' and date '9999-12-01' then
    raise exception 'invalid payout calendar month' using errcode = '22023';
  end if;
  v_from := p_month::timestamp at time zone 'America/Sao_Paulo';
  v_to := (p_month + interval '1 month') at time zone 'America/Sao_Paulo';

  with landed as (
    select (p.completed_at at time zone 'America/Sao_Paulo')::date as day, sum(p.amount_cents) as cents
    from public.store_payouts p
    where p.store_id=v_store and p.status='completed' and p.completed_at>=v_from and p.completed_at<v_to
    group by 1
  ), planning as (
    select p.sale_id,p.amount_cents,(p.created_at at time zone 'America/Sao_Paulo')::date as generated,
      (p.created_at at time zone 'America/Sao_Paulo')::date as day,'awaiting'::text as kind
    from public.store_payouts p
    where p.store_id=v_store and p.status='awaiting_approval' and p.created_at>=v_from and p.created_at<v_to
    union all
    select p.sale_id,p.amount_cents,(p.created_at at time zone 'America/Sao_Paulo')::date,
      ((p.approved_at + interval '24 hours') at time zone 'America/Sao_Paulo')::date,'expected'
    from public.store_payouts p
    where p.store_id=v_store and p.status in ('pending','processing')
      and p.approved_at>=v_from-interval '24 hours' and p.approved_at<v_to-interval '24 hours'
  ), groups as (
    select p.day,p.kind,sum(p.amount_cents) as cents,count(*) as count,min(p.generated) as first_generated,
      max(p.generated) as last_generated,case when count(*)=1 then min(p.sale_id::text)::uuid end as sale_id
    from planning p group by p.day,p.kind
  )
  select jsonb_build_object(
    'landed',coalesce((select jsonb_agg(to_jsonb(l) order by l.day) from landed l),'[]'::jsonb),
    'planning',coalesce((select jsonb_agg((to_jsonb(g)-'sale_id') || jsonb_build_object('application_id',s.application_id) order by g.day,g.kind)
      from groups g left join public.sales s on s.store_id=v_store and s.id=g.sale_id),'[]'::jsonb),
    'undated_cents',coalesce((select sum(p.amount_cents) from public.store_payouts p
      where p.store_id=v_store and p.status in ('pending','processing') and p.approved_at is null
        and p.created_at>=v_from and p.created_at<v_to),0)
  ) into v_result;
  return v_result;
end;
$$;

create function public.store_payout_credit_page(p_day date, p_page integer default 1)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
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

revoke all on function public.store_payout_calendar(date),public.store_payout_credit_page(date,integer) from public,anon,authenticated,service_role;
grant execute on function public.store_payout_calendar(date),public.store_payout_credit_page(date,integer) to authenticated;
notify pgrst,'reload schema';

CREATE OR REPLACE FUNCTION public.store_payout_calendar(p_month date) RETURNS jsonb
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
      (x.expected_at at time zone 'America/Sao_Paulo')::date,'expected'
    from public.store_payouts p
    cross join lateral (select case when p.eligible_at is null then p.approved_at+interval '24 hours' when p.approved_at is not null then greatest(p.eligible_at,p.approved_at) end as expected_at) x
    where p.store_id=v_store and p.status in ('pending','processing')
      and x.expected_at>=v_from and x.expected_at<v_to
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

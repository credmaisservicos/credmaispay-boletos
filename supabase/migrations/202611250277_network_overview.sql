-- Rollback: drop function public.store_network_overview(date, date, uuid, text, text, integer).
-- The authenticated matrix administrator chooses report scope independently of the operational tab.
create function public.store_network_overview(
  p_from date, p_to date, p_store uuid default null, p_category text default null,
  p_status text default null, p_page integer default 1
)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_units uuid[];
  v_from timestamptz;
  v_to timestamptz;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  select array_agg(u.store_id) into v_units from private.network_units() u
  where p_store is null or u.store_id = p_store;
  if v_units is null then
    raise exception 'network administration required for this report' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to)
    or p_from < date '0001-01-01' or p_to > date '9999-12-31'
    or p_from > p_to or p_to - p_from > 1830 then
    raise exception 'invalid period' using errcode = '22023';
  end if;
  if p_category is not null and p_category not in (
    'propostas', 'fichas', 'vendas', 'balcao', 'pos-venda', 'caixa', 'antecipacoes', 'repasses', 'mensalidades'
  ) then
    raise exception 'invalid report category' using errcode = '22023';
  end if;
  v_from := p_from::timestamp at time zone 'America/Sao_Paulo';
  v_to := (p_to + 1)::timestamp at time zone 'America/Sao_Paulo';

  -- Categories share their source rows between the overview, totals and paginated lists.
  -- Amounts are serialized as strings so JavaScript can preserve every cent.
  with records(store_id, id, category, status, occurred_at, reference, amount_cents, detail_id, source) as (
    select a.store_id, a.id, 'propostas',
      case
        when a.status = 'sale_completed' and s.status = 'active' and c.status = 'pending' then 'awaiting_signature'
        when a.status = 'approved' and d.valid_until < v_today then 'expired'
        else a.status
      end,
      a.created_at, a.protocol, a.proposed_sale_amount_cents, a.id, null::text
    from public.applications a
    left join public.sales s on s.application_id = a.id and s.store_id = a.store_id
    left join public.sale_contracts c on c.sale_id = s.id and c.store_id = s.store_id
    left join lateral (
      select decision.valid_until from public.application_decisions decision
      where a.status = 'approved' and decision.application_id = a.id and decision.store_id = a.store_id
        and decision.action = 'approved'
      order by decision.created_at desc, decision.id desc limit 1
    ) d on true
    where (p_category is null or p_category = 'propostas') and a.store_id = any(v_units)
      and a.archived_at is null and a.discarded_at is null
      and a.created_at >= v_from and a.created_at < v_to

    union all
    select f.store_id, f.id, 'fichas', f.status, f.created_at, f.full_name, f.amount_cents, f.id, null
    from public.pre_applications f
    where p_category = 'fichas' and f.store_id = any(v_units) and f.created_at >= v_from and f.created_at < v_to

    union all
    select s.store_id, s.id, 'vendas', s.status, s.created_at, a.protocol, s.sale_amount_cents, a.id, null
    from public.sales s join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    where (p_category is null or p_category = 'vendas') and s.store_id = any(v_units)
      and s.created_at >= v_from and s.created_at < v_to

    union all
    select r.store_id, r.id, case when p_category = 'caixa' then 'caixa' else 'balcao' end,
      case when p_category = 'caixa' then 'retail' else r.payment_method end, r.paid_at,
      r.customer_name, r.total_cents, r.id, r.payment_method
    from public.store_retail_sales r
    where (p_category is null or p_category in ('balcao', 'caixa')) and r.store_id = any(v_units)
      and r.paid_at >= v_from and r.paid_at < v_to

    union all
    select e.store_id, e.id, 'pos-venda', e.kind, e.created_at, a.protocol, null, s.id, 'credit'
    from public.store_aftersale_events e
    join public.sales s on s.id = e.sale_id and s.store_id = e.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    where p_category = 'pos-venda' and e.store_id = any(v_units) and e.created_at >= v_from and e.created_at < v_to

    union all
    select c.store_id, c.id, 'pos-venda', c.status, c.created_at, r.customer_name, null, r.id, c.kind
    from public.store_retail_aftersale_cases c
    join public.store_retail_sales r on r.id = c.sale_id and r.store_id = c.store_id
    where p_category = 'pos-venda' and c.store_id = any(v_units) and c.created_at >= v_from and c.created_at < v_to

    union all
    select s.store_id, s.id, 'caixa', 'entry', s.entry_paid_at, null, s.entry_cents, s.application_id, s.entry_paid_method
    from public.sales s
    where p_category = 'caixa' and s.store_id = any(v_units) and s.entry_status = 'paid'
      and s.entry_paid_at >= v_from and s.entry_paid_at < v_to

    union all
    select i.store_id, i.id, 'caixa', 'installment', i.paid_at, null,
      coalesce(i.paid_amount_cents, i.amount_cents), s.application_id, i.paid_method
    from public.installments i join public.sales s on s.id = i.sale_id and s.store_id = i.store_id
    where p_category = 'caixa' and i.store_id = any(v_units) and i.status = 'paid'
      and i.paid_at >= v_from and i.paid_at < v_to

    union all
    select i.store_id, i.id, 'caixa', 'agreement', i.paid_at, null,
      coalesce(i.paid_amount_cents, i.amount_cents), null, null
    from public.agreement_installments i
    where p_category = 'caixa' and i.store_id = any(v_units) and i.status = 'paid'
      and i.paid_at >= v_from and i.paid_at < v_to

    union all
    select p.store_id, p.id, case when p.source = 'advance' then 'antecipacoes' else 'repasses' end,
      p.status, case when p.status = 'completed' then p.completed_at else p.created_at end,
      a.protocol, p.amount_cents, a.id, p.source
    from public.store_payouts p
    join public.sales s on s.id = p.sale_id and s.store_id = p.store_id
    join public.applications a on a.id = s.application_id and a.store_id = s.store_id
    where p.store_id = any(v_units)
      and (((p_category is null or p_category = 'antecipacoes') and p.source = 'advance')
        or (p_category = 'repasses' and p.source <> 'advance'))
      and ((p.status = 'completed' and p.completed_at >= v_from and p.completed_at < v_to)
        or (p.status <> 'completed' and p.created_at >= v_from and p.created_at < v_to))

    union all
    select f.store_id, f.id, 'mensalidades',
      case when f.status = 'open' and f.due_on < v_today then 'overdue' else f.status end,
      f.due_on::timestamp at time zone 'America/Sao_Paulo', null, f.amount_cents, f.id, f.kind
    from public.store_fees f
    where p_category = 'mensalidades' and f.store_id = any(v_units) and f.due_on between p_from and p_to
  ), filtered as materialized (
    select * from records r
    where p_status is null or r.status = p_status
      or (r.category = 'propostas' and p_status = 'analysis' and r.status in ('submitted', 'in_review'))
      or (r.category = 'vendas' and p_status = 'completed' and r.status in ('active', 'paid'))
  ), pagination as (
    select count(*) as total_count,
      least(greatest(coalesce(p_page, 1), 1), greatest(1, ceil(count(*) / 30.0)::integer)) as page
    from filtered
  ), totals as (
    select f.store_id, f.category, f.status, count(*) as count,
      coalesce(sum(f.amount_cents), 0)::text as cents
    from filtered f group by f.store_id, f.category, f.status
  )
  select jsonb_build_object(
    'total_count', pg.total_count,
    'page', pg.page,
    'totals', coalesce((select jsonb_agg(to_jsonb(t) order by t.store_id, t.category, t.status) from totals t), '[]'::jsonb),
    'items', coalesce((
      select jsonb_agg(to_jsonb(r) || jsonb_build_object('amount_cents', r.amount_cents::text)
        order by r.occurred_at desc, r.id asc, r.status asc)
      from (
        select f.* from filtered f where p_category is not null
        order by f.occurred_at desc, f.id asc, f.status asc limit 30 offset (pg.page - 1)::bigint * 30
      ) r
    ), '[]'::jsonb)
  ) into v_result from pagination pg;

  return v_result;
end;
$$;
revoke all on function public.store_network_overview(date, date, uuid, text, text, integer) from public, anon, authenticated, service_role;
grant execute on function public.store_network_overview(date, date, uuid, text, text, integer) to authenticated;

CREATE OR REPLACE FUNCTION public.store_payout_by_customer(p_store_id uuid, p_statuses text[] DEFAULT NULL::text[], p_source text DEFAULT NULL::text, p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date, p_sale_ids uuid[] DEFAULT NULL::uuid[]) RETURNS TABLE(customer_name text, application_id uuid, amount_cents bigint, payout_count bigint, filter_cents bigint, filter_count bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with filtered as (
    select p.amount_cents, a.customer_id, a.id as application_id
    from public.store_payouts p
    join public.sales s on s.id = p.sale_id
    join public.applications a on a.id = s.application_id
    where p.store_id = p_store_id
      and (p_statuses is null or p.status = any (p_statuses))
      and (p_source is null or p.source = p_source)
      and (p_from is null or p.created_at >= p_from::timestamp at time zone 'America/Sao_Paulo')
      and (p_to is null or p.created_at < (p_to + 1)::timestamp at time zone 'America/Sao_Paulo')
      and (p_sale_ids is null or p.sale_id = any (p_sale_ids))
  ),
  totals as (select coalesce(sum(f.amount_cents), 0)::bigint as cents, count(*)::bigint as n from filtered f),
  per as (
    select f.customer_id, (array_agg(f.application_id order by f.application_id))[1] as application_id,
           sum(f.amount_cents)::bigint as cents, count(*)::bigint as n
    from filtered f group by f.customer_id
  )
  select coalesce(c.full_name, 'Cliente'), per.application_id, per.cents, per.n, t.cents, t.n
  from per
  cross join totals t
  left join public.customers c on c.id = per.customer_id
  order by per.cents desc
  limit 10;
$$;

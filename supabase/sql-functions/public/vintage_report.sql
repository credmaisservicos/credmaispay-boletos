CREATE OR REPLACE FUNCTION public.vintage_report(p_store_id uuid DEFAULT NULL::uuid) RETURNS TABLE(month date, sales bigint, financed_cents bigint, late30_cents bigint, late60_cents bigint, late90_cents bigint, paid_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with items as (
    select date_trunc('month', s.created_at at time zone 'America/Sao_Paulo')::date as month, s.id as sale_id, i.amount_cents, i.status,
      case when i.status = 'paid' then (i.paid_at at time zone 'America/Sao_Paulo')::date - i.due_on
           when i.status = 'cancelled' then 0 else v_today - i.due_on end as late_days
    from public.sales s join public.installments i on i.sale_id = s.id
    where s.status <> 'cancelled' and (p_store_id is null or s.store_id = p_store_id)
      and s.created_at > now() - interval '18 months'
  )
  select month, count(distinct sale_id), sum(amount_cents)::bigint,
    coalesce(sum(amount_cents) filter (where late_days >= 30), 0)::bigint,
    coalesce(sum(amount_cents) filter (where late_days >= 60), 0)::bigint,
    coalesce(sum(amount_cents) filter (where late_days >= 90), 0)::bigint,
    coalesce(sum(amount_cents) filter (where status = 'paid'), 0)::bigint
  from items group by month order by month desc;
end; $$;

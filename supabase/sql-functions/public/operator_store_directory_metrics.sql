CREATE OR REPLACE FUNCTION public.operator_store_directory_metrics(p_stores uuid[], p_since date) RETURNS TABLE(store_id uuid, sold_cents bigint, open_cents bigint, overdue_cents bigint, open_count bigint, blocked boolean)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if cardinality(p_stores) > 500 then raise exception 'too many store IDs' using errcode = '22023'; end if;
  return query
  select st.id, coalesce(sold.cents, 0)::bigint, coalesce(balances.open_cents, 0)::bigint,
    coalesce(balances.overdue_cents, 0)::bigint, apps.n,
    case when st.active then public.store_billing_block(st.id) else false end
  from public.stores st
  cross join lateral (
    select sum(s.sale_amount_cents) as cents from public.sales s
    where s.store_id = st.id and s.created_at >= p_since::timestamp at time zone 'America/Sao_Paulo'
  ) sold
  cross join lateral (
    select sum(i.amount_cents) as open_cents,
      sum(i.amount_cents) filter (where i.due_on < (now() at time zone 'America/Sao_Paulo')::date) as overdue_cents
    from public.installments i where i.store_id = st.id and i.status not in ('paid', 'cancelled')
  ) balances
  cross join lateral (
    select count(*) as n from public.applications a
    where a.store_id = st.id and a.status in ('submitted', 'in_review', 'needs_information')
  ) apps
  where st.id = any(p_stores);
end
$$;

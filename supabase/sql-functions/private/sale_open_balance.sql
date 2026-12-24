CREATE OR REPLACE FUNCTION private.sale_open_balance(p_sale_id uuid) RETURNS TABLE(open_count integer, open_cents bigint, next_due_on date, next_amount_cents bigint)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  with open_items as (
    select i.due_on, i.amount_cents from public.installments i
    where i.sale_id = p_sale_id and i.agreement_id is null and i.status not in ('paid', 'cancelled')
    union all
    select ai.due_on, ai.amount_cents from public.agreement_installments ai
    join public.agreements ag on ag.id = ai.agreement_id and ag.status = 'active'
    where ag.sale_id = p_sale_id and ai.status = 'open'
  ), next_item as (select due_on, amount_cents from open_items order by due_on limit 1)
  select count(*)::integer, coalesce(sum(amount_cents), 0)::bigint,
    (select due_on from next_item), (select amount_cents from next_item)
  from open_items;
$$;

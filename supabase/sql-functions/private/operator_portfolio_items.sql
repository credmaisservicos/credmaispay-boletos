CREATE OR REPLACE FUNCTION private.operator_portfolio_items(p_stores uuid[]) RETURNS TABLE(store_id uuid, item_id uuid, item_kind text, amount_cents bigint, due_on date)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select i.store_id,i.id,'installment'::text,i.amount_cents,i.due_on from public.installments i
  join public.sales s on s.id=i.sale_id and s.store_id=i.store_id
  where i.store_id=any(p_stores) and s.status='active' and i.status not in ('paid','cancelled') and i.agreement_id is null and i.written_off_at is null
  union all
  select i.store_id,i.id,'agreement',i.amount_cents,i.due_on from public.agreement_installments i
  join public.agreements a on a.id=i.agreement_id and a.store_id=i.store_id
  join public.sales s on s.id=a.sale_id and s.store_id=a.store_id
  where i.store_id=any(p_stores) and s.status='active' and a.status='active' and i.status='open';
$$;

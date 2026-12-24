CREATE OR REPLACE FUNCTION private.operator_receivable_rows(p_today date, p_store_id uuid, p_from date, p_to date, p_query text)
RETURNS TABLE(id uuid, store_id uuid, sale_id uuid, installment_number integer, due_on date, amount_cents bigint,
  status text, paid_method text, kind text, view text, period_day date)
    LANGUAGE sql STABLE SECURITY INVOKER
    SET search_path TO ''
    AS $$
  -- Sale entries have their own ledger. A renegotiation replaces the original rows, never adds to them.
  with items as (
    select i.id, i.store_id, i.sale_id, i.installment_number, i.due_on, i.amount_cents, i.paid_amount_cents,
           i.status::text as status, i.paid_method::text as paid_method, i.paid_at, 'installment'::text as kind
    from public.installments i
    where i.status <> 'cancelled' and i.agreement_id is null and (p_store_id is null or i.store_id=p_store_id)
    union all
    select i.id, i.store_id, a.sale_id, i.number, i.due_on, i.amount_cents, i.paid_amount_cents,
           i.status::text, i.paid_method::text, i.paid_at, case when i.is_entry then 'agreement_entry' else 'agreement' end
    from public.agreement_installments i join public.agreements a on a.id=i.agreement_id and a.store_id=i.store_id
    where (i.status='paid' or (i.status='open' and a.status='active')) and (p_store_id is null or i.store_id=p_store_id)
  )
  select i.id, i.store_id, i.sale_id, i.installment_number, i.due_on,
    case when i.status='paid' then coalesce(i.paid_amount_cents, i.amount_cents) else i.amount_cents end,
    i.status, i.paid_method, i.kind,
    case when i.status='paid' then 'pagos' when d.day<p_today then 'atrasados' else 'proximos' end, d.day
  from items i
  cross join lateral (select case when i.status='paid' then (i.paid_at at time zone 'America/Sao_Paulo')::date
                            else private.collection_effective_due_on(i.due_on) end as day offset 0) d
  where (select private.is_operator()) and (p_from is null or d.day>=p_from) and (p_to is null or d.day<=p_to)
    and (p_query is null or exists (
      select 1 from public.sales s
      join public.applications a on a.id=s.application_id and a.store_id=s.store_id
      left join public.customers c on c.id=a.customer_id and c.store_id=s.store_id
      join public.stores st on st.id=s.store_id
      where s.id=i.sale_id and s.store_id=i.store_id and
        (strpos(lower(c.full_name),p_query)>0 or strpos(lower(a.protocol),p_query)>0 or strpos(lower(st.name),p_query)>0)
    ));
$$;

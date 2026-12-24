CREATE OR REPLACE FUNCTION private.store_portfolio_positions(p_stores uuid[], p_day date) RETURNS TABLE(store_id uuid, open_cents bigint, overdue_cents bigint, late_customers bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with obligations as (
    select s.store_id,s.application_id,i.amount_cents,i.due_on from public.installments i
    join public.sales s on s.id=i.sale_id and s.store_id=i.store_id
    where i.store_id=any(p_stores) and s.status='active' and i.status not in ('paid','cancelled') and i.agreement_id is null
    union all
    select s.store_id,s.application_id,i.amount_cents,i.due_on from public.agreement_installments i
    join public.agreements a on a.id=i.agreement_id and a.store_id=i.store_id
    join public.sales s on s.id=a.sale_id and s.store_id=a.store_id
    where i.store_id=any(p_stores) and s.status='active' and a.status='active' and i.status not in ('paid','cancelled')
  ), metrics as (
    select o.store_id,coalesce(sum(o.amount_cents),0)::bigint open_cents,
      coalesce(sum(o.amount_cents) filter(where o.due_on<p_day),0)::bigint overdue_cents,
      count(distinct a.customer_id) filter(where o.due_on<p_day) late_customers
    from obligations o join public.applications a on a.id=o.application_id and a.store_id=o.store_id group by o.store_id
  )
  select st.id,coalesce(m.open_cents,0),coalesce(m.overdue_cents,0),coalesce(m.late_customers,0)
  from unnest(p_stores) st(id) left join metrics m on m.store_id=st.id;
$$;

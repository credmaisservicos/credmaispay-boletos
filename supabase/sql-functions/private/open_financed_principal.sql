CREATE OR REPLACE FUNCTION private.open_financed_principal(p_cpf text, p_store_id uuid, p_exclude_application uuid) RETURNS bigint
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with eligible_cases as (
    select a.id,a.status
    from public.customers c join public.applications a on a.customer_id=c.id
    where p_store_id is null and c.cpf=p_cpf and a.buyer_company is null and a.id is distinct from p_exclude_application
    union all
    select a.id,a.status from public.applications a
    where a.store_id=p_store_id and a.id is distinct from p_exclude_application
  ), open_sales as (
    select least(s.sale_amount_cents-s.entry_cents,
      round((s.sale_amount_cents-s.entry_cents)::numeric
        * (coalesce(i.balance,0)+coalesce(g.balance,0))/s.total_installments_cents))::bigint as amount
    from eligible_cases a join public.sales s on s.application_id=a.id
    left join lateral (
      select sum(greatest(i.amount_cents-coalesce(i.paid_amount_cents,0),0)) as balance
      from public.installments i where i.sale_id=s.id
        and i.status not in ('paid','cancelled') and i.written_off_at is null
    ) i on true
    left join lateral (
      select sum(g.original_cents::numeric
        * greatest(gi.amount_cents-coalesce(gi.paid_amount_cents,0),0)/g.total_cents) as balance
      from public.agreements g join public.agreement_installments gi on gi.agreement_id=g.id and gi.status='open'
      where g.sale_id=s.id and g.status='active'
    ) g on true
    where s.status='active' and s.total_installments_cents>0
  ), reservations as (
    select d.approved_sale_amount_cents-d.approved_entry_cents as amount
    from eligible_cases a
    join lateral (
      select x.approved_sale_amount_cents,x.approved_entry_cents,x.valid_until
      from public.application_decisions x where x.application_id=a.id and x.action='approved'
      order by x.created_at desc,x.id desc limit 1
    ) d on d.valid_until>=(now() at time zone 'America/Sao_Paulo')::date
    where a.status='approved' and not exists(select from public.sales s where s.application_id=a.id)
  )
  select coalesce(sum(amount),0)::bigint from (select amount from open_sales union all select amount from reservations) balance;
$$;

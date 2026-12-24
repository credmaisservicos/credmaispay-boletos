CREATE OR REPLACE FUNCTION public.store_repurchase_candidates() RETURNS TABLE(customer_id uuid, full_name text, phone text, purchases bigint, paid bigint, total bigint, open_cents bigint, last_sale_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_store uuid := (select private.current_store_id());
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_all boolean := (select private.store_sees_all());
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  return query
  with per_customer as (
    select c.id, c.full_name, c.phone, c.cpf,
      count(distinct s.id) as purchases,
      count(i.id) filter (where i.status = 'paid') as paid,
      count(i.id) filter (where i.status <> 'cancelled') as total,
      coalesce(sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled')), 0) as open_cents,
      count(i.id) filter (where i.status not in ('paid', 'cancelled') and i.due_on < v_today) as late,
      max(s.created_at) as last_sale_at
    from public.customers c
    join public.applications a on a.customer_id = c.id
    join public.sales s on s.application_id = a.id and s.status <> 'cancelled'
    left join public.installments i on i.sale_id = s.id
    where c.store_id = v_store and (v_all or a.created_by = (select auth.uid()))
    group by c.id
  )
  select p.id, p.full_name, p.phone, p.purchases, p.paid, p.total, p.open_cents::bigint, p.last_sale_at
  from per_customer p
  where p.late = 0 and p.total > 0 and p.paid::numeric / p.total >= 0.5
    and not exists (select 1 from public.cpf_restrictions r where r.cpf = p.cpf and r.removed_at is null)
  order by (p.paid::numeric / p.total) desc, p.last_sale_at desc
  limit 300;
end; $$;

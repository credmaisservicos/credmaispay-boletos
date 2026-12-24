CREATE OR REPLACE FUNCTION public.operator_preapproval_candidates() RETURNS TABLE(id uuid, cpf text, full_name text, store_id uuid, store_name text)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('credit')) then raise exception 'credit access required' using errcode = '42501'; end if;
  return query
  select c.id, c.cpf, c.full_name, c.store_id, st.name
  from public.customers c join public.stores st on st.id = c.store_id
  where exists (
    select 1 from public.applications a
    join public.sales s on s.application_id = a.id join public.installments i on i.sale_id = s.id
    where a.customer_id = c.id and i.status = 'paid'
    group by s.id having count(*) >= 3
  ) and not exists (
    select 1 from public.applications a
    join public.sales s on s.application_id = a.id join public.installments i on i.sale_id = s.id
    where a.customer_id = c.id and i.status not in ('paid', 'cancelled') and i.due_on < v_today
  ) and not exists (
    select 1 from public.cpf_preapprovals p where p.cpf = c.cpf and p.revoked_at is null and p.valid_until >= v_today
  )
  order by c.full_name, c.id limit 24;
end
$$;

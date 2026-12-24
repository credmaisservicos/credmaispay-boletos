CREATE OR REPLACE FUNCTION public.risk_concentration() RETURNS TABLE(store_id uuid, name text, open_cents bigint, share numeric)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with o as (
    select s.store_id, sum(i.amount_cents) as cents from public.installments i join public.sales s on s.id = i.sale_id
    where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null group by s.store_id
  ), t as (select coalesce(sum(cents), 0) as total from o)
  select o.store_id, st.name, o.cents::bigint, case when t.total > 0 then round(o.cents::numeric / t.total, 4) else 0 end
  from o cross join t join public.stores st on st.id = o.store_id where st.slug not like 'loja-teste-qa-%' order by o.cents desc limit 20;
end; $$;

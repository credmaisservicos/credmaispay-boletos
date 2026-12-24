CREATE OR REPLACE FUNCTION public.receivables_aging() RETURNS TABLE(store_id uuid, store_name text, current_cents bigint, d1_30_cents bigint, d31_60_cents bigint, d61_90_cents bigint, d90_plus_cents bigint, overdue_count bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) and not (select private.store_can('financeiro_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select st.id, st.name,
    coalesce(sum(i.amount_cents) filter (where i.due_on >= v_today), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 1 and 30), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 31 and 60), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on between 61 and 90), 0)::bigint,
    coalesce(sum(i.amount_cents) filter (where v_today - i.due_on > 90), 0)::bigint,
    count(i.id) filter (where i.due_on < v_today)
  from public.stores st
  left join (
    select i.id, i.store_id, i.due_on, i.amount_cents from public.installments i
    where i.status not in ('paid', 'cancelled') and exists (select 1 from public.sales s where s.id = i.sale_id and s.status = 'active')
    union all
    select ai.id, ai.store_id, ai.due_on, ai.amount_cents from public.agreement_installments ai
    join public.agreements a on a.id = ai.agreement_id and a.status = 'active'
    where ai.status = 'open'
  ) i on i.store_id = st.id
  group by st.id, st.name
  order by st.name;
end;
$$;

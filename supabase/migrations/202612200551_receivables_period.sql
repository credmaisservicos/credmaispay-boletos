-- Financeiro > Recebimentos period filter: optional p_from/p_to on the installment list (existing callers unchanged)
drop function public.operator_billing_installment_page(date, uuid, date, text, text, integer);
create function public.operator_billing_installment_page(p_today date, p_store_id uuid, p_day date, p_filter text, p_query text, p_page integer, p_from date default null, p_to date default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $$
declare
  v_query text := nullif(lower(left(p_query, 100)), '');
  v_ascending boolean := p_filter not in ('pagas', 'todas');
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_today is null or p_filter is null
    or p_filter not in ('cobrar', 'futuras', 'abertas', 'vencidas', 'semana', 'proximas', 'sem-boleto', 'pagas', 'todas') then
    raise exception 'invalid installment filters' using errcode = '22023';
  end if;

  return (
    with filtered as not materialized (
      select i.id, i.store_id, i.sale_id, i.installment_number, i.due_on, i.amount_cents,
        i.status, i.boleto_url, i.digitable_line, i.paid_method
      from public.installments i
      where (p_store_id is null or i.store_id = p_store_id)
        and (p_day is null or i.due_on = p_day)
        -- Period: payment date for paid installments, due date for the others.
        and (p_from is null or (case when p_filter = 'pagas' then (i.paid_at at time zone 'America/Sao_Paulo')::date else i.due_on end) >= p_from)
        and (p_to is null or (case when p_filter = 'pagas' then (i.paid_at at time zone 'America/Sao_Paulo')::date else i.due_on end) <= p_to)
        and case p_filter
          when 'abertas' then i.status not in ('paid', 'cancelled')
          when 'cobrar' then i.status not in ('paid', 'cancelled') and i.due_on <= p_today + 30
          when 'futuras' then i.status not in ('paid', 'cancelled') and i.due_on > p_today + 30
          when 'vencidas' then i.status not in ('paid', 'cancelled') and i.due_on < p_today
          when 'semana' then i.status not in ('paid', 'cancelled') and i.due_on between p_today and p_today + 7
          when 'proximas' then i.status not in ('paid', 'cancelled') and i.due_on >= p_today
          when 'sem-boleto' then i.status = 'scheduled' and i.boleto_url is null
          when 'pagas' then i.status = 'paid'
          else true
        end
        and (v_query is null or exists (
          select 1
          from public.sales s
          left join public.applications a on a.id = s.application_id and a.store_id = s.store_id
          left join public.customers c on c.id = a.customer_id and c.store_id = s.store_id
          left join public.stores st on st.id = s.store_id
          where s.id = i.sale_id and s.store_id = i.store_id
            and (strpos(lower(c.full_name), v_query) > 0 or strpos(lower(a.protocol), v_query) > 0
              or strpos(lower(st.name), v_query) > 0)
        ))
    ), counts as (
      select count(*) as total from filtered
    ), page as (
      select total, least(greatest(1, least(coalesce(p_page, 1), 1000000)), greatest(0, total - 1) / 50 + 1) as number
      from counts
    ), rows as (
      select f.* from filtered f
      order by case when v_ascending then f.due_on end, case when not v_ascending then f.due_on end desc, f.id
      limit 50 offset (((select number from page) - 1) * 50)
    )
    select jsonb_build_object('page', p.number, 'total', p.total, 'rows', coalesce((
      select jsonb_agg(to_jsonb(r) order by case when v_ascending then r.due_on end,
        case when not v_ascending then r.due_on end desc, r.id)
      from rows r
    ), '[]'::jsonb))
    from page p
  );
end;
$$;
revoke all on function public.operator_billing_installment_page(date, uuid, date, text, text, integer, date, date) from public, anon, service_role;
grant execute on function public.operator_billing_installment_page(date, uuid, date, text, text, integer, date, date) to authenticated;

-- Financeiro > Recebimentos totals per store and view (upcoming, overdue, paid) for an optional period:
-- payment date for paid installments, due date for the others. Operator session, RLS applies.
create function public.operator_receivables_summary(p_store_id uuid default null, p_from date default null, p_to date default null)
returns table(store_id uuid, view text, installment_count bigint, amount_cents bigint)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select i.store_id, v.view, count(*)::bigint, coalesce(sum(i.amount_cents), 0)::bigint
  from public.installments i
  cross join lateral (select
    case when i.status = 'paid' then 'pagos' when i.status = 'cancelled' then null when i.due_on < v_today then 'atrasados' else 'proximos' end as view,
    case when i.status = 'paid' then (i.paid_at at time zone 'America/Sao_Paulo')::date else i.due_on end as day) v
  where v.view is not null and (p_store_id is null or i.store_id = p_store_id)
    and (p_from is null or v.day >= p_from) and (p_to is null or v.day <= p_to)
  group by i.store_id, v.view;
end;
$$;
revoke all on function public.operator_receivables_summary(uuid, date, date) from public, anon, service_role;
grant execute on function public.operator_receivables_summary(uuid, date, date) to authenticated;

notify pgrst, 'reload schema';

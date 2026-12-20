-- Operator customer list by store: with p_store_id, only CPFs registered at that store are listed and their purchases
-- and balances count only that store's sales. Without it the list is unchanged (whole network).
drop function public.operator_customer_list(text, text, integer, integer);
create function public.operator_customer_list(p_search text, p_filter text, p_limit integer, p_offset integer, p_store_id uuid default null)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_search text := nullif(trim(coalesce(p_search, '')), '');
  v_digits text := regexp_replace(coalesce(p_search, ''), '\D', '', 'g');
  v_read_cpf boolean := coalesce((select private.operator_can('credit')), false);
  v_financial_filter boolean := coalesce(p_filter in ('ativos', 'atraso', 'bons'), false);
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), case when v_read_cpf then 50000 else 100 end);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_unfiltered boolean := v_search is null and coalesce(p_filter, '') = '';
  v_result jsonb;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  with unfiltered_names as materialized (
    -- Choose the same current name used by the grouped search before expanding a whole CPF.
    select distinct on (c.cpf) c.cpf, c.full_name as name
    from public.customers c
    where v_unfiltered and (p_store_id is null or c.store_id = p_store_id)
    order by c.cpf, c.created_at desc, c.id
  ), unfiltered_page as materialized (
    select c.cpf
    from unfiltered_names c
    order by c.name, c.cpf
    limit v_limit offset v_offset
  ), matching_records as (
    select c.*
    from public.customers c
    where not v_unfiltered and (p_store_id is null or c.store_id = p_store_id) and (v_search is null or c.full_name ilike '%' || v_search || '%'
      or (length(v_digits) >= 3 and ((v_read_cpf and c.cpf like '%' || v_digits || '%')
        or regexp_replace(c.phone, '\D', '', 'g') like '%' || v_digits || '%')))
    union all
    select c.*
    from unfiltered_page p join public.customers c on c.cpf = p.cpf and (p_store_id is null or c.store_id = p_store_id)
  ), people as (
    select c.cpf,
      (array_agg(c.full_name order by c.created_at desc, c.id))[1] as name,
      (array_agg(c.phone order by c.created_at desc, c.id))[1] as phone,
      (array_agg(concat_ws('/', nullif(c.city, ''), nullif(c.state, '')) order by c.created_at desc, c.id))[1] as city,
      (array_agg(c.birth_date order by c.created_at desc, c.id) filter (where c.birth_date is not null))[1] as birth_date,
      array_agg(distinct c.store_id) as store_ids
    from matching_records c
    group by c.cpf
  ), candidates as materialized (
    select p.*, case when p_filter = 'aniversariantes' then extract(day from p.birth_date) end as sort_day
    from people p
    where p_filter is distinct from 'aniversariantes' or extract(month from p.birth_date) = extract(month from v_today)
  ), selected as materialized (
    -- Names and birthdays can be paged before reading any installments.
    select p.* from candidates p order by p.sort_day nulls last, p.name, p.cpf
    limit case when not v_financial_filter then v_limit end
    offset case when not v_financial_filter and not v_unfiltered then v_offset else 0 end
  ), money as (
    select c.cpf,
      count(distinct s.id) filter (where s.status = 'active') as purchases,
      count(distinct s.id) filter (where s.status = 'paid') as paid_off,
      count(i.id) filter (where i.status = 'paid' and (i.paid_at at time zone 'America/Sao_Paulo')::date <= i.due_on) as on_time,
      coalesce(sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled')), 0) as open_cents,
      coalesce(sum(i.amount_cents) filter (where i.status not in ('paid', 'cancelled') and i.due_on < v_today), 0) as overdue_cents
    from selected p
    join public.customers c on c.cpf = p.cpf and (p_store_id is null or c.store_id = p_store_id)
    join public.applications a on a.customer_id = c.id and a.status = 'sale_completed'
    join public.sales s on s.application_id = a.id and s.status in ('active', 'paid')
    left join public.installments i on i.sale_id = s.id
    group by c.cpf
  ), rows as (
    select p.*, coalesce(m.purchases, 0) as purchases, coalesce(m.paid_off, 0) as paid_off,
      coalesce(m.on_time, 0) as on_time, coalesce(m.open_cents, 0) as open_cents, coalesce(m.overdue_cents, 0) as overdue_cents
    from selected p left join money m on m.cpf = p.cpf
  ), filtered as (
    select * from rows
    where case coalesce(p_filter, '')
      when 'ativos' then open_cents > 0
      when 'atraso' then overdue_cents > 0
      when 'bons' then overdue_cents = 0 and (paid_off >= 1 or on_time >= 3)
      else true end
  ), paged as (
    select * from filtered order by sort_day nulls last, name, cpf
    limit v_limit offset case when v_financial_filter then v_offset else 0 end
  )
  select jsonb_build_object('total', case
    when v_unfiltered then (select count(*) from unfiltered_names)
    when v_financial_filter then (select count(*) from filtered)
    else (select count(*) from candidates) end, 'rows', coalesce((
    select jsonb_agg(case when v_read_cpf then to_jsonb(p)
      else (to_jsonb(p) - 'cpf') || jsonb_build_object('cpf', '***.***.***-' || right(p.cpf, 2), 'customer_id', c.id)
      end order by p.sort_day nulls last, p.name, p.cpf)
    from paged p
    left join lateral (select x.id from public.customers x where not v_read_cpf and x.cpf = p.cpf and (p_store_id is null or x.store_id = p_store_id)
      order by x.created_at desc, x.id limit 1) c on true
  ), '[]'::jsonb)) into v_result;
  return v_result;
end;
$$;
revoke all on function public.operator_customer_list(text, text, integer, integer, uuid) from public, anon, authenticated, service_role;
grant execute on function public.operator_customer_list(text, text, integer, integer, uuid) to authenticated;

notify pgrst, 'reload schema';

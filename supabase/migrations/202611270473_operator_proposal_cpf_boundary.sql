-- Keep proposal filtering and reports in RLS, and project CPF by the viewer's credit capability.
create or replace function public.application_request_list(
  p_page integer default 1,
  p_operator boolean default false,
  p_store_id uuid default null,
  p_query text default '',
  p_statuses text[] default null,
  p_management text default 'active',
  p_from date default null,
  p_to date default null,
  p_min bigint default null,
  p_max bigint default null,
  p_author uuid default null,
  p_waiting boolean default false,
  p_order text default 'recentes',
  p_pending_contract boolean default false,
  p_export boolean default false,
  p_ids uuid[] default null
)
returns jsonb
language plpgsql stable security invoker set search_path = ''
as $$
declare
  v_store uuid;
  v_read_cpf boolean := not p_operator or coalesce((select private.operator_can('credit')), false);
  v_query text := lower(trim(coalesce(p_query, '')));
  v_digits text := regexp_replace(v_query, '[^0-9]', '', 'g');
  v_phone_digits text := regexp_replace(v_digits, '^55([0-9]{10,11})$', '\1');
  v_now timestamptz := now();
  v_today date := (v_now at time zone 'America/Sao_Paulo')::date;
  v_recent timestamptz := v_now - interval '720 hours';
  v_previous timestamptz := v_now - interval '1440 hours';
  v_result jsonb;
begin
  if p_operator is null or p_export is null or p_waiting is null or p_pending_contract is null
    or p_management is null or p_management not in ('active', 'archived', 'discarded')
    or p_order is null or p_order not in ('recentes', 'antigas', 'cliente', 'valor')
    or length(v_query) > 100 or cardinality(p_ids) > 200 then
    raise exception 'invalid request list filters' using errcode = '22023';
  end if;

  if p_operator then
    if not (select private.is_operator()) or (p_export and not v_read_cpf) then
      raise exception 'operator access required' using errcode = '42501';
    end if;
    v_store := p_store_id;
  else
    v_store := (select private.current_store_id());
    if v_store is null or (p_store_id is not null and p_store_id <> v_store)
      or (p_export and not coalesce((select private.store_can('propostas_exportar')), false)) then
      raise exception 'store access required' using errcode = '42501';
    end if;
  end if;

  with matched as materialized (
    select a.id, a.protocol, a.status, a.store_id, a.customer_id, a.proposed_sale_amount_cents,
      a.proposed_installment_count, a.proposed_installment_cents, a.proposed_payment_frequency,
      a.customer_waiting, a.archived_at, a.discarded_at, a.submitted_at, a.created_at,
      c.full_name as customer_name,
      case when v_read_cpf then c.cpf else '***.***.***-' || right(c.cpf, 2) end as cpf,
      st.name as store_name, d.valid_until,
      case when not p_operator and a.status = 'approved' and d.valid_until < v_today
        then 'expired' else a.status end as display_status,
      a.customer_waiting and a.status in ('submitted', 'in_review') as waiting
    from public.applications a
    left join public.customers c on c.id = a.customer_id and c.store_id = a.store_id
    left join public.stores st on st.id = a.store_id
    left join lateral (
      select decision.valid_until
      from public.application_decisions decision
      where not p_operator and a.status = 'approved'
        and decision.application_id = a.id and decision.action = 'approved'
      order by decision.created_at desc, decision.id desc
      limit 1
    ) d on true
    where (v_store is null or a.store_id = v_store)
      and (p_operator or case p_management
        when 'archived' then a.archived_at is not null
        when 'discarded' then a.discarded_at is not null
        else a.archived_at is null and a.discarded_at is null end)
      and (p_author is null or a.created_by = p_author)
      and (p_from is null or a.created_at >= (p_from::timestamp at time zone 'America/Sao_Paulo'))
      and (p_to is null or a.created_at < ((p_to + 1)::timestamp at time zone 'America/Sao_Paulo'))
      and (p_min is null or a.proposed_sale_amount_cents >= p_min)
      and (p_max is null or a.proposed_sale_amount_cents <= p_max)
      and (p_ids is null or a.id = any(p_ids))
      and (v_query = '' or strpos(lower(c.full_name), v_query) > 0 or strpos(lower(a.protocol), v_query) > 0
        or (p_operator and strpos(lower(st.name), v_query) > 0)
        or (v_read_cpf and length(v_digits) >= 3 and strpos(c.cpf, v_digits) > 0)
        or (not p_operator and length(v_digits) >= 8 and strpos(c.phone, right(v_digits, 8)) > 0)
        or (p_operator and v_query ~ '^[0-9()+. -]+$' and length(v_phone_digits) >= 8
          and strpos(regexp_replace(c.phone, '[^0-9]', '', 'g'), v_phone_digits) > 0))
  ), base as materialized (
    select * from matched where not p_waiting or waiting
  ), filtered as materialized (
    select b.* from base b
    where (p_statuses is null or b.display_status = any(p_statuses))
      and (not p_pending_contract or (b.status = 'sale_completed' and exists (
        select 1
        from public.sales sale
        join public.sale_contracts contract on contract.sale_id = sale.id
        where sale.application_id = b.id and contract.status = 'pending'
      )))
  ), totals as (
    select count(*) as n, greatest(1, (count(*) + 49) / 50) as pages from filtered
  ), bounds as (
    select n, case when p_export then 1 else greatest(1, least(coalesce(p_page, 1), pages)) end as page from totals
  ), chosen as (
    select f.* from filtered f
    order by case when p_order = 'valor' then f.proposed_sale_amount_cents end desc,
      case when p_order = 'cliente' then coalesce(f.customer_name, '') collate pg_catalog."pt-BR-x-icu" end,
      case when p_order = 'antigas' then f.created_at end,
      f.created_at desc, f.id
    limit case when p_export then 5000 else 50 end
    offset (select (page - 1) * 50 from bounds)
  ), items as (
    select c.*,
      case when not p_export and not p_operator then a.sale_description end as sale_description,
      sale.status as sale_status, sale.entry_cents, sale.entry_status, sale.entry_charge_method, contract.status as contract_status,
      assignment.user_id as assigned_to,
      case when analyst.user_id is not null then coalesce(analyst.display_name, 'Operador') end as analyst_name
    from chosen c
    left join public.applications a on not p_export and not p_operator and a.id = c.id
    left join public.sales sale on not p_export and not p_operator
      and c.status = 'sale_completed' and sale.application_id = c.id
    left join public.sale_contracts contract on contract.sale_id = sale.id
    left join public.application_assignments assignment on p_operator and assignment.application_id = c.id
    left join public.user_memberships analyst on analyst.user_id = assignment.user_id
  ), status_counts as (
    select display_status, count(*) as n from base where not p_export group by display_status
  ), sent as materialized (
    select id, store_id, store_name, status, submitted_at,
      (submitted_at at time zone 'America/Sao_Paulo')::date as submitted_day
    from matched
    where p_operator and not p_export and status <> 'draft'
      and submitted_at >= ((v_today - 89)::timestamp at time zone 'America/Sao_Paulo')
      and submitted_at <= v_now
  ), cohorts as (
    select s.*, s.submitted_at >= v_recent as recent, exists (
      select 1
      from public.sales sale
      join public.sale_contracts contract on contract.sale_id = sale.id
      where sale.application_id = s.id and contract.status = 'accepted'
    ) as accepted
    from sent s where s.submitted_at >= v_previous
  ), funnel as (
    select recent, jsonb_build_array(count(*), count(*) filter (where status in ('approved', 'sale_completed', 'expired')),
      count(*) filter (where accepted), count(*) filter (where status = 'sale_completed')) as stages
    from cohorts group by recent
  ), daily as (
    select submitted_day, count(*) as n from sent group by submitted_day
  ), stores as (
    select store_id as id, coalesce(store_name, 'Loja') as name, count(*) as sent,
      count(*) filter (where status in ('approved', 'sale_completed', 'expired')) as approved
    from sent where submitted_at >= v_recent
    group by store_id, store_name order by sent desc, store_id limit 10
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(i) - 'waiting' order by
      case when p_order = 'valor' then i.proposed_sale_amount_cents end desc,
      case when p_order = 'cliente' then coalesce(i.customer_name, '') collate pg_catalog."pt-BR-x-icu" end,
      case when p_order = 'antigas' then i.created_at end,
      i.created_at desc, i.id) from items i), '[]'::jsonb),
    'count', bounds.n, 'page', bounds.page,
    'status_counts', coalesce((select jsonb_object_agg(display_status, n) from status_counts), '{}'::jsonb),
    'waiting_count', (select count(*) from matched where not p_export and waiting),
    'first_open_id', (select id from filtered where p_operator and not p_export
      and status in ('submitted', 'in_review', 'needs_information') order by created_at desc, id limit 1),
    'store_name', (select name from public.stores where p_operator and not p_export and id = v_store),
    'current_funnel', coalesce((select stages from funnel where recent), '[0,0,0,0]'::jsonb),
    'previous_funnel', coalesce((select stages from funnel where not recent), '[0,0,0,0]'::jsonb),
    'daily', coalesce((select jsonb_object_agg(submitted_day::text, n) from daily), '{}'::jsonb),
    'store_rates', coalesce((select jsonb_agg(to_jsonb(s) order by s.sent desc, s.id) from stores s), '[]'::jsonb)
  ) into v_result
  from bounds;

  return v_result;
end;
$$;

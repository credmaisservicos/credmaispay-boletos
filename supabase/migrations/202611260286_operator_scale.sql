create index customers_cpf_created_idx on public.customers (cpf, created_at, id);

create function public.operator_overdue_workbench(
  p_query text, p_store_id uuid, p_min_days integer, p_max_days integer, p_page integer, p_selected uuid
)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_page is null or p_page not between 1 and 1000000 or p_query is null or length(p_query) > 100
    or p_min_days is null or p_min_days not between 1 and 91 or p_max_days < p_min_days then
    raise exception 'invalid overdue filters' using errcode = '22023';
  end if;

  with overdue as materialized (
    select i.id, i.store_id, i.sale_id, i.installment_number, i.due_on, i.amount_cents, i.boleto_url, i.written_off_at,
      v_today - i.due_on as late_days
    from public.installments i
    where i.status not in ('paid', 'cancelled') and i.due_on < v_today
  ), filtered as materialized (
    select o.* from overdue o
    where (p_store_id is null or o.store_id = p_store_id) and o.late_days >= p_min_days
      and (p_max_days is null or o.late_days <= p_max_days)
      and (p_query = '' or exists (
        select 1 from public.sales s
        join public.applications a on a.id = s.application_id
        join public.customers c on c.id = a.customer_id
        join public.stores st on st.id = s.store_id
        where s.id = o.sale_id and (
          strpos(lower(c.full_name), lower(p_query)) > 0 or strpos(lower(a.protocol), lower(p_query)) > 0
          or strpos(lower(st.name), lower(p_query)) > 0
        )
      ))
  ), page as (
    select * from filtered order by due_on, id limit 50 offset (p_page::bigint - 1) * 50
  ), overdue_sales as (
    select sale_id, count(*) as installment_count from overdue group by sale_id
  ), latest_contact as materialized (
    select c.id, c.sale_id, c.installment_id, c.channel, c.outcome, c.promised_on, c.note, c.created_at, c.promise_status
    from overdue_sales s
    cross join lateral (
      select * from public.collection_contacts c where c.sale_id = s.sale_id order by c.created_at desc, c.id desc limit 1
    ) c
  ), promises as materialized (
    select * from latest_contact where promise_status = 'open' and promised_on <= v_today
  ), agenda as (
    select * from promises order by promised_on, id limit 20
  ), ranked as (
    select store_id as id, sum(amount_cents) as cents from overdue group by store_id
    order by cents desc, id limit 6
  ), aging as (
    select case when late_days <= 7 then 1 when late_days <= 15 then 2 when late_days <= 30 then 3
                when late_days <= 60 then 4 when late_days <= 90 then 5 else 6 end as bucket,
      count(*) as count, sum(amount_cents) as cents
    from overdue group by 1
  )
  select jsonb_build_object(
    'items', coalesce((select jsonb_agg(to_jsonb(page) order by due_on, id) from page), '[]'::jsonb),
    'total', (select count(*) from filtered),
    'total_count', (select count(*) from overdue),
    'total_cents', (select coalesce(sum(amount_cents), 0) from overdue),
    'aging', coalesce((select jsonb_agg(to_jsonb(aging) order by bucket) from aging), '[]'::jsonb),
    'store_rank', coalesce((select jsonb_agg(to_jsonb(ranked) order by cents desc, id) from ranked), '[]'::jsonb),
    'no_contact', (select count(*) from overdue_sales where not exists (select 1 from latest_contact c where c.sale_id = overdue_sales.sale_id)),
    'promises_due', (select count(*) from promises),
    'agenda', coalesce((select jsonb_agg(to_jsonb(agenda) order by promised_on, id) from agenda), '[]'::jsonb),
    'contacts', coalesce((select jsonb_agg(to_jsonb(c)) from latest_contact c where c.sale_id in (select sale_id from page)), '[]'::jsonb),
    'picked', (select to_jsonb(o) from overdue o where o.id = p_selected),
    'picked_siblings', (select s.installment_count from overdue_sales s join overdue o on o.sale_id = s.sale_id where o.id = p_selected)
  ) into v_result;
  return v_result;
end
$$;

create function public.operator_store_directory_metrics(p_stores uuid[], p_since date)
returns table (store_id uuid, sold_cents bigint, open_cents bigint, overdue_cents bigint, open_count bigint, blocked boolean)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  if cardinality(p_stores) > 500 then raise exception 'too many store IDs' using errcode = '22023'; end if;
  return query
  select st.id, coalesce(sold.cents, 0)::bigint, coalesce(balances.open_cents, 0)::bigint,
    coalesce(balances.overdue_cents, 0)::bigint, apps.n,
    case when st.active then public.store_billing_block(st.id) else false end
  from public.stores st
  cross join lateral (
    select sum(s.sale_amount_cents) as cents from public.sales s
    where s.store_id = st.id and s.created_at >= p_since::timestamp at time zone 'America/Sao_Paulo'
  ) sold
  cross join lateral (
    select sum(i.amount_cents) as open_cents,
      sum(i.amount_cents) filter (where i.due_on < (now() at time zone 'America/Sao_Paulo')::date) as overdue_cents
    from public.installments i where i.store_id = st.id and i.status not in ('paid', 'cancelled')
  ) balances
  cross join lateral (
    select count(*) as n from public.applications a
    where a.store_id = st.id and a.status in ('submitted', 'in_review', 'needs_information')
  ) apps
  where st.id = any(p_stores);
end
$$;

create function public.operator_preapproval_summary()
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_result jsonb;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  with offers as materialized (
    select p.cpf, p.amount_cents, p.valid_until, p.created_at,
      p.revoked_at is null and p.valid_until >= v_today as active,
      p.created_at >= now() - interval '90 days' as recent
    from public.cpf_preapprovals p
    where (p.revoked_at is null and p.valid_until >= v_today) or p.created_at >= now() - interval '90 days'
  ), conversions as materialized (
    select p.*, exists (
      select 1 from public.customers c join public.applications a on a.customer_id = c.id
      where c.cpf = p.cpf and a.status = 'sale_completed' and a.created_at >= p.created_at
    ) as used
    from offers p
  ), per_store as (
    select person.store_id, st.name, count(*) filter (where o.active) as active,
      count(*) filter (where o.recent) as offered, count(*) filter (where o.recent and o.used) as used
    from conversions o
    cross join lateral (select c.store_id from public.customers c where c.cpf = o.cpf order by c.created_at, c.id limit 1) person
    join public.stores st on st.id = person.store_id
    group by person.store_id, st.name
    order by active desc, offered desc, person.store_id limit 12
  )
  select jsonb_build_object(
    'active_count', count(*) filter (where active),
    'active_cents', coalesce(sum(amount_cents) filter (where active), 0),
    'largest_cents', max(amount_cents) filter (where active),
    'expiring', count(*) filter (where active and valid_until <= v_today + 7),
    'recent_count', count(*) filter (where recent),
    'used_count', count(*) filter (where recent and used),
    'stores', coalesce((select jsonb_agg(to_jsonb(p) order by p.active desc, p.offered desc, p.store_id) from per_store p), '[]'::jsonb)
  ) from conversions into v_result;
  return v_result;
end
$$;

create function public.operator_preapproval_candidates()
returns table (id uuid, cpf text, full_name text, store_id uuid, store_name text)
language plpgsql stable security invoker set search_path = '' as $$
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

create function public.operator_preapproval_campaign(p_store_id uuid, p_after uuid default null)
returns table (id uuid, cpf text, full_name text, phone text, amount_cents bigint, max_installments smallint, valid_until date)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'credit access required' using errcode = '42501'; end if;
  return query
  select p.id, p.cpf, person.full_name, person.phone, p.amount_cents, p.max_installments, p.valid_until
  from public.cpf_preapprovals p
  cross join lateral (select c.store_id, c.full_name, c.phone from public.customers c where c.cpf = p.cpf order by c.created_at, c.id limit 1) person
  where p.revoked_at is null and p.valid_until >= (now() at time zone 'America/Sao_Paulo')::date
    and person.store_id = p_store_id and (p_after is null or p.id > p_after)
  order by p.id limit 1000;
end
$$;

create function public.operator_fee_months(p_from date, p_to date)
returns table (month date, invoice_count bigint, paid_count bigint, paid_cents bigint)
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select f.reference_month, count(*) filter (where f.status <> 'cancelled'), count(*) filter (where f.status = 'paid'),
    coalesce(sum(f.amount_cents) filter (where f.status = 'paid'), 0)::bigint
  from public.store_fees f where f.reference_month between p_from and p_to
  group by f.reference_month order by f.reference_month;
end
$$;

revoke all on function public.operator_overdue_workbench(text, uuid, integer, integer, integer, uuid),
  public.operator_store_directory_metrics(uuid[], date), public.operator_preapproval_summary(),
  public.operator_preapproval_candidates(), public.operator_preapproval_campaign(uuid, uuid),
  public.operator_fee_months(date, date) from public, anon;
grant execute on function public.operator_overdue_workbench(text, uuid, integer, integer, integer, uuid),
  public.operator_store_directory_metrics(uuid[], date), public.operator_preapproval_summary(),
  public.operator_preapproval_candidates(), public.operator_preapproval_campaign(uuid, uuid),
  public.operator_fee_months(date, date) to authenticated;
notify pgrst, 'reload schema';

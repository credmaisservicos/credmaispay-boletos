CREATE OR REPLACE FUNCTION public.operator_overdue_workbench(p_query text, p_store_id uuid, p_min_days integer, p_max_days integer, p_page integer, p_selected uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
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
      v_today - private.collection_effective_due_on(i.due_on) as late_days
    from public.installments i
    where i.status not in ('paid', 'cancelled') and i.due_on < v_today and private.collection_effective_due_on(i.due_on) < v_today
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

CREATE OR REPLACE FUNCTION public.collection_queue_today() RETURNS TABLE(sale_id uuid, application_id uuid, store_name text, customer_name text, phone text, overdue_cents bigint, overdue_count bigint, max_days_late integer, last_contact_at timestamp with time zone, promised_on date, broken_promise boolean, priority integer)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  with overdue as (
    select i.sale_id, sum(i.amount_cents)::bigint as cents, count(*) as items, max(v_today - private.collection_effective_due_on(i.due_on)) as days
    from public.installments i join public.sales s on s.id = i.sale_id
    where s.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today and private.collection_effective_due_on(i.due_on) < v_today
    group by i.sale_id
  ), contact as (
    select distinct on (cc.sale_id) cc.sale_id, cc.created_at, cc.promised_on, cc.promise_status
    from public.collection_contacts cc order by cc.sale_id, cc.created_at desc
  )
  select o.sale_id, s.application_id, st.name, c.full_name, c.phone, o.cents, o.items, o.days, ct.created_at, ct.promised_on,
    coalesce(ct.promised_on < v_today and ct.promise_status in ('open', 'broken'), false),
    (case when ct.promised_on < v_today and ct.promise_status in ('open', 'broken') then 1000 else 0 end
     + case when ct.promised_on = v_today then 800 else 0 end
     + case when ct.created_at is null then 300 when ct.created_at < now() - interval '3 days' then 200 else 0 end
     + least(o.days, 120) * 3)::integer
  from overdue o
  join public.sales s on s.id = o.sale_id
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id
  join public.stores st on st.id = s.store_id
  left join contact ct on ct.sale_id = o.sale_id
  where not (ct.promised_on is not null and ct.promised_on > v_today and ct.promise_status = 'open')
    and not exists (select 1 from public.agreements ag where ag.sale_id = o.sale_id and ag.status = 'active')
  order by 12 desc, o.cents desc
  limit 200;
end; $$;

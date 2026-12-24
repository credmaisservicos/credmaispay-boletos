CREATE OR REPLACE FUNCTION public.operator_insights(p_days integer) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 7), 365));
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'days', v_days,
    'funnel', jsonb_build_object(
      'forms', (select count(*) from public.pre_applications where created_at >= v_since),
      'submitted', (select count(*) from public.applications where submitted_at >= v_since),
      'approved', (select count(*) from public.applications where submitted_at >= v_since and status in ('approved', 'sale_completed', 'expired')),
      'sales', (select count(*) from public.sales where created_at >= v_since and status <> 'cancelled'),
      'paid_off', (select count(*) from public.sales s where s.created_at >= v_since and s.status <> 'cancelled'
        and not exists (select 1 from public.installments i where i.sale_id = s.id and i.status not in ('paid', 'cancelled')))),
    'by_store', coalesce((select jsonb_agg(x order by (x ->> 'submitted')::int desc) from (
      select jsonb_build_object('store_id', st.id, 'store', st.name, 'submitted', count(a.*), 'approved', count(a.*) filter (where a.status in ('approved', 'sale_completed', 'expired')),
        'rejected', count(a.*) filter (where a.status = 'rejected'),
        'forms', (select count(*) from public.pre_applications p where p.store_id = st.id and p.created_at >= v_since)) as x
      from public.stores st left join public.applications a on a.store_id = st.id and a.submitted_at >= v_since
      where st.active and st.slug not like 'loja-teste-qa-%' group by st.id) q), '[]'::jsonb),
    'by_hour', coalesce((select jsonb_object_agg(h, n) from (select extract(hour from submitted_at at time zone 'America/Sao_Paulo')::int as h, count(*) as n from public.applications where submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'by_weekday', coalesce((select jsonb_object_agg(w, n) from (select extract(dow from submitted_at at time zone 'America/Sao_Paulo')::int as w, count(*) as n from public.applications where submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'by_city', coalesce((select jsonb_agg(x order by (x ->> 'cents')::bigint desc) from (
      select jsonb_build_object('city', coalesce(nullif(c.city, ''), 'sem cidade') || coalesce('/' || c.state, ''), 'sales', count(*), 'cents', sum(s.sale_amount_cents)) as x
      from public.sales s join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
      where s.created_at >= v_since and s.status <> 'cancelled' group by c.city, c.state order by sum(s.sale_amount_cents) desc limit 15) q), '[]'::jsonb),
    'by_segment', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('segment', coalesce(st.segment, 'outros'), 'sales', count(*), 'avg_cents', round(avg(s.sale_amount_cents))) as x
      from public.sales s join public.stores st on st.id = s.store_id where s.created_at >= v_since and s.status <> 'cancelled' group by st.segment) q), '[]'::jsonb),
    'agreements', jsonb_build_object('count', (select count(*) from public.agreements where created_at >= v_since),
      'discount_cents', (select coalesce(sum(discount_cents), 0) from public.agreements where created_at >= v_since),
      'total_cents', (select coalesce(sum(total_cents), 0) from public.agreements where created_at >= v_since)),
    'cancellations', jsonb_build_object('sales', (select count(*) from public.sales where status = 'cancelled' and created_at >= v_since),
      'requests', (select count(*) from public.sale_cancellation_requests where created_at >= v_since),
      'returns', (select count(*) from public.sale_cancellation_requests where created_at >= v_since and kind = 'devolucao')),
    'inactive_stores', coalesce((select jsonb_agg(jsonb_build_object('id', st.id, 'name', st.name, 'last', (select max(a.submitted_at) from public.applications a where a.store_id = st.id)))
      from public.stores st where st.active and st.slug not like 'loja-teste-qa-%'
        and not exists (select 1 from public.applications a where a.store_id = st.id and a.submitted_at > now() - interval '30 days')), '[]'::jsonb),
    'refusal_alerts', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('id', st.id, 'name', st.name, 'rejected', count(*) filter (where a.status = 'rejected'), 'decided', count(*)) as x
      from public.stores st join public.applications a on a.store_id = st.id
      where a.submitted_at >= v_since and a.status in ('approved', 'sale_completed', 'expired', 'rejected') and st.slug not like 'loja-teste-qa-%'
      group by st.id having count(*) >= 5 and count(*) filter (where a.status = 'rejected')::numeric / count(*) > 0.5) q), '[]'::jsonb),
    'contacts_to_fix', (select count(*) from public.customers c where length(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g')) < 10 or coalesce(c.email, '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
    'first_unpaid', coalesce((select jsonb_agg(x) from (
      select jsonb_build_object('application_id', s.application_id, 'name', c.full_name, 'store', st.name, 'due_on', i.due_on, 'cents', i.amount_cents) as x
      from public.installments i join public.sales s on s.id = i.sale_id join public.applications a on a.id = s.application_id
      join public.customers c on c.id = a.customer_id join public.stores st on st.id = s.store_id
      where i.installment_number = 1 and i.status not in ('paid', 'cancelled') and i.due_on < v_today and s.status = 'active' and i.agreement_id is null
      order by i.due_on limit 50) q), '[]'::jsonb)
  );
end; $_$;

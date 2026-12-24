CREATE OR REPLACE FUNCTION private.store_insights(p_days integer) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_since timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 7), 365));
  v_month date := date_trunc('month', (now() at time zone 'America/Sao_Paulo'))::date;
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  return jsonb_build_object(
    'days', v_days,
    'forms', (select count(*) from public.pre_applications p where p.store_id = v_store and p.created_at >= v_since),
    'forms_converted', (select count(*) from public.pre_applications p where p.store_id = v_store and p.created_at >= v_since
      and exists (select 1 from public.applications a join public.customers c on c.id = a.customer_id where a.store_id = v_store and c.cpf = p.cpf and a.submitted_at >= p.created_at)),
    'submitted', (select count(*) from public.applications a where a.store_id = v_store and a.submitted_at >= v_since),
    'sales', (select count(*) from public.sales s where s.store_id = v_store and s.status <> 'cancelled' and s.created_at >= v_since),
    'avg_ticket_cents', (select coalesce(round(avg(s.sale_amount_cents)), 0) from public.sales s where s.store_id = v_store and s.status <> 'cancelled' and s.created_at >= v_since),
    'avg_installments', (select coalesce(round(avg(s.installment_count), 1), 0) from public.sales s where s.store_id = v_store and s.status <> 'cancelled' and s.created_at >= v_since),
    'top_products', coalesce((select jsonb_agg(t order by t ->> 'count' desc) from (
      select jsonb_build_object('product', coalesce(nullif(trim(lower(a.sale_description)), ''), 'sem descrição'), 'count', count(*), 'cents', sum(s.sale_amount_cents)) as t
      from public.sales s join public.applications a on a.id = s.application_id
      where s.store_id = v_store and s.status <> 'cancelled' and s.created_at >= v_since
      group by coalesce(nullif(trim(lower(a.sale_description)), ''), 'sem descrição') order by count(*) desc limit 5) x), '[]'::jsonb),
    'by_hour', coalesce((select jsonb_object_agg(h, n) from (select extract(hour from a.submitted_at at time zone 'America/Sao_Paulo')::int as h, count(*) as n
      from public.applications a where a.store_id = v_store and a.submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'by_weekday', coalesce((select jsonb_object_agg(w, n) from (select extract(dow from a.submitted_at at time zone 'America/Sao_Paulo')::int as w, count(*) as n
      from public.applications a where a.store_id = v_store and a.submitted_at >= v_since group by 1) x), '{}'::jsonb),
    'month_sales_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s where s.store_id = v_store and s.status <> 'cancelled' and (s.created_at at time zone 'America/Sao_Paulo')::date >= v_month),
    'goals', coalesce((select jsonb_agg(jsonb_build_object('user_id', g.user_id, 'target_cents', g.target_cents,
        'done_cents', (select coalesce(sum(s.sale_amount_cents), 0) from public.sales s join public.applications a on a.id = s.application_id
          where s.store_id = v_store and s.status <> 'cancelled' and (s.created_at at time zone 'America/Sao_Paulo')::date >= v_month and (g.user_id is null or a.created_by = g.user_id))))
      from public.store_goals g where g.store_id = v_store and g.month = v_month), '[]'::jsonb)
  );
end; $$;

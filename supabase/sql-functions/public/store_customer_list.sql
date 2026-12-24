CREATE OR REPLACE FUNCTION public.store_customer_list(p_store_id uuid, p_query text DEFAULT ''::text, p_filter text DEFAULT ''::text, p_neighborhood text DEFAULT ''::text, p_min_spent_cents bigint DEFAULT NULL::bigint, p_page integer DEFAULT 1, p_page_size integer DEFAULT 50, p_tag text DEFAULT ''::text) RETURNS TABLE(id uuid, full_name text, cpf text, phone text, neighborhood text, city text, created_at timestamp with time zone, birth_date date, purchase_count integer, spent_cents bigint, is_late boolean, last_status text, last_at timestamp with time zone, application_count integer, total_count bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with params as (
    select (now() at time zone 'America/Sao_Paulo')::date as today,
           lower(trim(coalesce(p_query, ''))) as q,
           regexp_replace(coalesce(p_query, ''), '\D', '', 'g') as digits,
           lower(trim(coalesce(p_neighborhood, ''))) as hood,
           lower(regexp_replace(btrim(coalesce(p_tag, '')), '\s+', ' ', 'g')) as tag,
           greatest(1, least(coalesce(p_page_size, 50), 200)) as size,
           greatest(1, coalesce(p_page, 1)) as page
  ),
  base as (
    select c.*
    from public.customers c, params p
    where c.store_id = p_store_id
      and ((p_filter = 'arquivados' and c.archived_at is not null) or (coalesce(p_filter,'') <> 'arquivados' and
        (c.archived_at is null or exists (select 1 from public.sales s join public.applications a on a.id = s.application_id
          where a.customer_id = c.id and s.status = 'active'
            and ((s.entry_cents > 0 and s.entry_status = 'pending')
              or exists (select 1 from public.installments i where i.sale_id = s.id and i.status not in ('paid','cancelled'))
              or exists (select 1 from public.agreements ag join public.agreement_installments ai on ai.agreement_id = ag.id
                where ag.sale_id = s.id and ag.status = 'active' and ai.status not in ('paid','cancelled')))))))
      and (p.q = '' or lower(c.full_name) like '%' || p.q || '%'
           or (length(p.digits) >= 3 and (c.cpf like '%' || p.digits || '%' or c.phone like '%' || p.digits || '%')))
      and (p.hood = '' or lower(trim(coalesce(c.neighborhood, ''))) = p.hood)
      and (p.tag = '' or exists (select 1 from public.store_customer_tags t
           where t.store_id = c.store_id and t.customer_id = c.id and p.tag = any (t.tags)))
  ),
  apps as (
    select a.customer_id, count(*)::integer as application_count, max(a.created_at) as last_at,
           (array_agg(a.status order by a.created_at desc))[1] as last_status
    from public.applications a
    where a.customer_id in (select b.id from base b)
    group by a.customer_id
  ),
  purchases as (
    select a.customer_id, count(*)::integer as purchase_count,
           coalesce(sum(s.sale_amount_cents) filter (where s.status <> 'cancelled'), 0)::bigint as spent_cents,
           bool_or(exists (select 1 from public.installments i, params p
                           where i.sale_id = s.id and s.status = 'active' and i.status not in ('paid', 'cancelled') and i.due_on < p.today)) as is_late
    from public.sales s
    join public.applications a on a.id = s.application_id
    where a.customer_id in (select b.id from base b)
    group by a.customer_id
  ),
  filtered as (
    select b.id, b.full_name, b.cpf, b.phone, b.neighborhood, b.city, b.created_at, b.birth_date,
           coalesce(pu.purchase_count, 0) as purchase_count, coalesce(pu.spent_cents, 0)::bigint as spent_cents,
           coalesce(pu.is_late, false) as is_late, ap.last_status, ap.last_at, coalesce(ap.application_count, 0) as application_count
    from base b
    cross join params p
    left join apps ap on ap.customer_id = b.id
    left join purchases pu on pu.customer_id = b.id
    where (coalesce(p_filter, '') in ('','arquivados')
           or (p_filter = 'atraso' and coalesce(pu.is_late, false))
           or (p_filter = 'recorrentes' and coalesce(pu.purchase_count, 0) >= 2)
           or (p_filter = 'aniversario' and extract(month from b.birth_date) = extract(month from p.today))
           or (p_filter = 'inativos' and coalesce(ap.last_at, b.created_at) < (p.today - interval '6 months'))
           or (p_filter = 'aniversario_hoje' and extract(month from b.birth_date) = extract(month from p.today)
               and extract(day from b.birth_date) = extract(day from p.today))
           or (p_filter = 'lembretes' and exists (select 1 from public.store_customer_notes n
               where n.customer_id = b.id and n.store_id = b.store_id and not n.done and n.remind_on is not null)))
      and (p_min_spent_cents is null or coalesce(pu.spent_cents, 0) >= p_min_spent_cents)
  )
  select f.*, count(*) over () as total_count
  from filtered f, params p
  order by f.full_name
  offset (select (p.page - 1) * p.size from params p) limit (select p.size from params p);
$$;

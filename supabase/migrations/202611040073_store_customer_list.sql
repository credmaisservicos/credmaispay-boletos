-- Store customer list filtered and paged in the database. The page used to load the first 1000 customers
-- (alphabetical) and filter in the app, so late, birthday and inactive customers past that point never showed.
-- SECURITY INVOKER: the caller's row-level security applies (store, and staff who only see their own customers).

create function public.store_customer_list(
  p_store_id uuid,
  p_query text default '',
  p_filter text default '',
  p_neighborhood text default '',
  p_min_spent_cents bigint default null,
  p_page integer default 1,
  p_page_size integer default 50
)
returns table (
  id uuid, full_name text, cpf text, phone text, neighborhood text, city text, created_at timestamptz, birth_date date,
  purchase_count integer, spent_cents bigint, is_late boolean, last_status text, last_at timestamptz, application_count integer,
  total_count bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with params as (
    select (now() at time zone 'America/Sao_Paulo')::date as today,
           lower(trim(coalesce(p_query, ''))) as q,
           regexp_replace(coalesce(p_query, ''), '\D', '', 'g') as digits,
           lower(trim(coalesce(p_neighborhood, ''))) as hood,
           greatest(1, least(coalesce(p_page_size, 50), 200)) as size,
           greatest(1, coalesce(p_page, 1)) as page
  ),
  base as (
    select c.*
    from public.customers c, params p
    where c.store_id = p_store_id
      and (p.q = '' or lower(c.full_name) like '%' || p.q || '%'
           or (length(p.digits) >= 3 and (c.cpf like '%' || p.digits || '%' or c.phone like '%' || p.digits || '%')))
      and (p.hood = '' or lower(trim(coalesce(c.neighborhood, ''))) = p.hood)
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
    where (coalesce(p_filter, '') = ''
           or (p_filter = 'atraso' and coalesce(pu.is_late, false))
           or (p_filter = 'recorrentes' and coalesce(pu.purchase_count, 0) >= 2)
           or (p_filter = 'aniversario' and extract(month from b.birth_date) = extract(month from p.today))
           or (p_filter = 'inativos' and coalesce(ap.last_at, b.created_at) < (p.today - interval '6 months')))
      and (p_min_spent_cents is null or coalesce(pu.spent_cents, 0) >= p_min_spent_cents)
  )
  select f.*, count(*) over () as total_count
  from filtered f, params p
  order by f.full_name
  offset (select (p.page - 1) * p.size from params p) limit (select p.size from params p);
$$;

-- Distinct neighborhoods of the store's customers (segment filter), same row-level security.
create function public.store_customer_neighborhoods(p_store_id uuid)
returns table (neighborhood text)
language sql
stable
security invoker
set search_path = ''
as $$
  select min(trim(c.neighborhood))
  from public.customers c
  where c.store_id = p_store_id and trim(coalesce(c.neighborhood, '')) <> ''
  group by lower(trim(c.neighborhood))
  order by 1
  limit 500;
$$;

revoke all on function public.store_customer_list(uuid, text, text, text, bigint, integer, integer) from public, anon;
revoke all on function public.store_customer_neighborhoods(uuid) from public, anon;
grant execute on function public.store_customer_list(uuid, text, text, text, bigint, integer, integer) to authenticated;
grant execute on function public.store_customer_neighborhoods(uuid) to authenticated;

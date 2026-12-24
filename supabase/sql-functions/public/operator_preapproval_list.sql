CREATE OR REPLACE FUNCTION public.operator_preapproval_list(p_query text DEFAULT ''::text, p_filter text DEFAULT 'active'::text, p_page integer DEFAULT 1, p_page_size integer DEFAULT 50) RETURNS TABLE(id uuid, cpf text, full_name text, amount_cents bigint, max_installments smallint, valid_until date, note text, created_at timestamp with time zone, revoked_at timestamp with time zone, total_count bigint)
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  with params as (
    select (now() at time zone 'America/Sao_Paulo')::date as today,
           lower(trim(coalesce(p_query, ''))) as q,
           regexp_replace(coalesce(p_query, ''), '\D', '', 'g') as digits,
           greatest(1, least(coalesce(p_page_size, 50), 200)) as size,
           greatest(1, coalesce(p_page, 1)) as page
  ),
  base as (
    select p.*, (select c.full_name from public.customers c where c.cpf = p.cpf order by c.created_at limit 1) as full_name
    from public.cpf_preapprovals p, params x
    where case coalesce(p_filter, 'active')
            when 'expiring' then p.revoked_at is null and p.valid_until between x.today and x.today + 7
            when 'history' then p.revoked_at is not null or p.valid_until < x.today
            else p.revoked_at is null and p.valid_until >= x.today end
  ),
  filtered as (
    select r.* from base r, params x
    where x.q = '' or lower(coalesce(r.full_name, '')) like '%' || x.q || '%' or (length(x.digits) >= 3 and r.cpf like '%' || x.digits || '%')
  )
  select f.id, f.cpf, f.full_name, f.amount_cents, f.max_installments, f.valid_until, f.note, f.created_at, f.revoked_at, count(*) over () as total_count
  from filtered f
  order by case when coalesce(p_filter, 'active') = 'history' then null else f.valid_until end, f.created_at desc
  offset (select (page - 1) * size from params) limit (select size from params);
$$;

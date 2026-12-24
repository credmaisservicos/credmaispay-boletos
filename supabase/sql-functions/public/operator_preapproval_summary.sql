CREATE OR REPLACE FUNCTION public.operator_preapproval_summary() RETURNS jsonb
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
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

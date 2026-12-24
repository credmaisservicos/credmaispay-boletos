CREATE OR REPLACE FUNCTION public.my_units() RETURNS TABLE(store_id uuid, name text, city text, state text, role text, is_first boolean, active boolean, blocked boolean, billing text, billing_start date, open_fees integer, overdue_fees integer)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.id, case when s.parent_store_id is not null then concat_ws(' · ', s.name, nullif(trim(s.neighborhood), '')) else s.name end,
    s.city, s.state, x.role, x.is_first, s.active,
    case when x.role = 'store_admin' then private.store_is_blocked(s.id) end,
    case when x.role <> 'store_admin' then null
      when private.store_is_blocked(s.id) then 'blocked'
      when f.overdue_n > 0 then 'overdue'
      when f.open_n > 0 then 'open'
      when s.billing_start_on > t.d then 'trial'
      else 'ok' end,
    case when x.role = 'store_admin' then s.billing_start_on end,
    case when x.role = 'store_admin' then f.open_n end,
    case when x.role = 'store_admin' then f.overdue_n end
  from private.account_store_units(null) x
  join public.stores s on s.id = x.store_id
  cross join (select (now() at time zone 'America/Sao_Paulo')::date as d) t
  cross join lateral (
    select count(*) filter (where sf.status = 'open')::integer as open_n,
           count(*) filter (where sf.status = 'open' and sf.due_on < t.d)::integer as overdue_n
    from public.store_fees sf where sf.store_id = s.id) f
  order by x.is_first desc, s.name, s.id
$$;

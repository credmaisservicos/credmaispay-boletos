CREATE OR REPLACE FUNCTION public.network_store_defaults() RETURNS TABLE(store_id uuid, staff_sees_own_only boolean, low_balance_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not exists (select 1 from private.network_units()) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  return query
  select s.id, s.staff_sees_own_only, coalesce(b.low_balance_cents, 3000)::bigint
  from private.network_units() u
  join public.stores s on s.id = u.store_id
  left join public.store_credit_balances b on b.store_id = s.id
  order by s.name, s.id;
end; $$;

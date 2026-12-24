CREATE OR REPLACE FUNCTION public.network_goals(p_month date) RETURNS TABLE(store_id uuid, target_cents bigint, done_cents bigint, sales bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_month date := date_trunc('month', coalesce(p_month, (now() at time zone 'America/Sao_Paulo')::date))::date;
begin
  if not exists (select 1 from private.network_units()) then
    raise exception 'network administration required' using errcode = '42501';
  end if;
  if v_month < date '2020-01-01' or v_month > date '2100-01-01' then raise exception 'invalid month' using errcode = '22023'; end if;
  return query
  select u.store_id,
    (select g.target_cents from public.store_goals g where g.store_id = u.store_id and g.month = v_month and g.user_id is null),
    coalesce(x.cents, 0)::bigint, coalesce(x.n, 0)::bigint
  from private.network_units() u
  left join lateral (
    select sum(s.sale_amount_cents) as cents, count(*) as n from public.sales s
    where s.store_id = u.store_id and s.status <> 'cancelled'
      and s.created_at >= v_month::timestamp at time zone 'America/Sao_Paulo'
      and s.created_at < (v_month + interval '1 month')::timestamp at time zone 'America/Sao_Paulo'
  ) x on true;
end; $$;

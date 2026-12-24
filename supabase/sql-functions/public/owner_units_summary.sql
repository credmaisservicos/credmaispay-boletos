CREATE OR REPLACE FUNCTION public.owner_units_summary(p_from date, p_to date, p_store uuid DEFAULT NULL::uuid) RETURNS TABLE(store_id uuid, name text, city text, state text, is_first boolean, sales_count bigint, sales_cents bigint, sales_cancelled_count bigint, applications_waiting bigint, advances_open_count bigint, advances_open_cents bigint, advances_completed_count bigint, advances_completed_cents bigint, advances_review_count bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare v_from timestamptz; v_to timestamptz; v_units uuid[];
begin
  select array_agg(u.store_id) into v_units from private.administered_units() u;
  if v_units is null then raise exception 'no administered unit' using errcode = '42501'; end if;
  if p_store is not null and not (p_store = any(v_units)) then raise exception 'unit not administered' using errcode = '42501'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to - p_from > 1830 then raise exception 'invalid period' using errcode = '22023'; end if;
  v_from := (p_from::timestamp) at time zone 'America/Sao_Paulo';
  v_to := ((p_to + 1)::timestamp) at time zone 'America/Sao_Paulo';
  if p_store is not null then v_units := array[p_store]; end if;
  return query
  select s.id, s.name, s.city, s.state,
    exists (select 1 from public.user_memberships m where m.user_id = (select auth.uid()) and m.store_id = s.id),
    coalesce(sa.n, 0), coalesce(sa.cents, 0), coalesce(sa.cancelled, 0),
    coalesce(ap.waiting, 0),
    coalesce(po.open_n, 0), coalesce(po.open_cents, 0), coalesce(po.done_n, 0), coalesce(po.done_cents, 0), coalesce(po.review_n, 0)
  from public.stores s
  left join lateral (
    select count(*) filter (where x.status <> 'cancelled') as n,
           coalesce(sum(x.sale_amount_cents) filter (where x.status <> 'cancelled'), 0)::bigint as cents,
           count(*) filter (where x.status = 'cancelled') as cancelled
    from public.sales x where x.store_id = s.id and x.created_at >= v_from and x.created_at < v_to) sa on true
  left join lateral (
    select count(*) as waiting from public.applications a where a.store_id = s.id and a.status in ('submitted', 'in_review')) ap on true
  left join lateral (
    select count(*) filter (where p.status in ('awaiting_approval', 'pending', 'processing')) as open_n,
           coalesce(sum(p.amount_cents) filter (where p.status in ('awaiting_approval', 'pending', 'processing')), 0)::bigint as open_cents,
           count(*) filter (where p.status = 'completed' and p.completed_at >= v_from and p.completed_at < v_to) as done_n,
           coalesce(sum(p.amount_cents) filter (where p.status = 'completed' and p.completed_at >= v_from and p.completed_at < v_to), 0)::bigint as done_cents,
           count(*) filter (where p.status = 'failed') as review_n
    from public.store_payouts p where p.store_id = s.id and p.status in ('awaiting_approval', 'pending', 'processing', 'completed', 'failed')) po on true
  where s.id = any(v_units)
  order by 5 desc, s.name;
end;
$$;

CREATE OR REPLACE FUNCTION public.stores_health(p_days integer) RETURNS TABLE(store_id uuid, name text, segment text, sales_now bigint, sales_cents_now bigint, sales_before bigint, sales_cents_before bigint, approved bigint, rejected bigint, open_cents bigint, overdue_cents bigint, overdue_before_ratio numeric)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_days integer := least(greatest(coalesce(p_days, 30), 7), 365);
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select s.id, s.name, s.segment,
    (select count(*) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => v_days)),
    (select coalesce(sum(x.sale_amount_cents), 0) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => v_days))::bigint,
    (select count(*) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => 2 * v_days) and x.created_at < now() - make_interval(days => v_days)),
    (select coalesce(sum(x.sale_amount_cents), 0) from public.sales x where x.store_id = s.id and x.status <> 'cancelled' and x.created_at >= now() - make_interval(days => 2 * v_days) and x.created_at < now() - make_interval(days => v_days))::bigint,
    (select count(*) from public.applications a where a.store_id = s.id and a.status in ('approved', 'sale_completed', 'expired') and a.submitted_at >= now() - make_interval(days => v_days)),
    (select count(*) from public.applications a where a.store_id = s.id and a.status = 'rejected' and a.submitted_at >= now() - make_interval(days => v_days)),
    (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales x on x.id = i.sale_id
      where x.store_id = s.id and x.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null)::bigint,
    (select coalesce(sum(i.amount_cents), 0) from public.installments i join public.sales x on x.id = i.sale_id
      where x.store_id = s.id and x.status = 'active' and i.status not in ('paid', 'cancelled') and i.agreement_id is null and i.due_on < v_today)::bigint,
    -- Overdue ratio as it was v_days ago: open then = not paid yet at that time; overdue then = also due before that day.
    (select case when coalesce(sum(i.amount_cents), 0) = 0 then null
      else round(coalesce(sum(i.amount_cents) filter (where i.due_on < v_today - v_days), 0)::numeric / sum(i.amount_cents), 4) end
     from public.installments i join public.sales x on x.id = i.sale_id
     where x.store_id = s.id and x.status <> 'cancelled' and x.created_at < now() - make_interval(days => v_days) and i.agreement_id is null
       and i.status <> 'cancelled' and (i.status <> 'paid' or i.paid_at > now() - make_interval(days => v_days)))
  from public.stores s where s.active and s.slug not like 'loja-teste-qa-%'
  order by 11 desc, 5 desc;
end; $$;

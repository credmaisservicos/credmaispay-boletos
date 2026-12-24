CREATE OR REPLACE FUNCTION public.operator_store_goals(p_month date) RETURNS TABLE(store_id uuid, target_cents bigint, sold_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_month date := date_trunc('month', coalesce(p_month, current_date))::date;
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
    select g.store_id, g.target_cents,
      coalesce((select sum(sa.sale_amount_cents)::bigint from public.sales sa where sa.store_id = g.store_id and sa.status <> 'cancelled'
        and sa.created_at >= v_month and sa.created_at < (v_month + interval '1 month')), 0)
    from public.store_goals g where g.month = v_month and g.user_id is null;
end; $$;

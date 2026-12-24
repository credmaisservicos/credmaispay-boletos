CREATE OR REPLACE FUNCTION public.bureau_period_summary(p_from timestamp with time zone, p_to timestamp with time zone) RETURNS TABLE(store_count bigint, charged_cents bigint, store_cost_cents bigint, operator_count bigint, operator_cost_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then raise exception 'access denied' using errcode = '42501'; end if;
  return query select
    count(*) filter (where b.source = 'store')::bigint,
    coalesce(sum(b.charged_cents - b.refunded_cents) filter (where b.source = 'store'), 0)::bigint,
    coalesce(sum(b.provider_cost_cents) filter (where b.source = 'store'), 0)::bigint,
    count(*) filter (where b.source = 'operator')::bigint,
    coalesce(sum(b.provider_cost_cents) filter (where b.source = 'operator'), 0)::bigint
  from public.bureau_consultations b
  where b.created_at >= p_from and b.created_at < p_to and b.status <> 'processando';
end;
$$;

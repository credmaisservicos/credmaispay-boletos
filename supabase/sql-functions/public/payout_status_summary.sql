CREATE OR REPLACE FUNCTION public.payout_status_summary() RETURNS TABLE(status text, item_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select p.status, count(*)::bigint, coalesce(sum(p.amount_cents), 0)::bigint from public.store_payouts p group by p.status;
end;
$$;

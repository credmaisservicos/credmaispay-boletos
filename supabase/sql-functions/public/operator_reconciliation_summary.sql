CREATE OR REPLACE FUNCTION public.operator_reconciliation_summary() RETURNS TABLE(kind text, item_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select k.kind, count(x.ref)::bigint, coalesce(sum(x.amount_cents), 0)::bigint
  from unnest(array['unknown_charge', 'duplicate_payment', 'payment_problem', 'payout_event', 'payout_stuck','asaas_operation_uncertain']) as k(kind)
  left join private.reconciliation_items() x on x.kind = k.kind
  group by k.kind;
end;
$$;

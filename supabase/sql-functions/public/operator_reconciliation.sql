CREATE OR REPLACE FUNCTION public.operator_reconciliation(p_kind text DEFAULT NULL::text, p_limit integer DEFAULT 200) RETURNS TABLE(kind text, ref text, happened_at timestamp with time zone, charge_id text, amount_cents bigint, outcome text, store_id uuid, store_name text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if not (select private.is_operator()) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select x.kind, x.ref, x.happened_at, x.charge_id, x.amount_cents, x.outcome, x.store_id, st.name
  from private.reconciliation_items() x
  left join public.stores st on st.id = x.store_id
  where p_kind is null or x.kind = p_kind
  order by x.happened_at desc nulls last
  limit least(greatest(coalesce(p_limit, 200), 1), 1000);
end;
$$;

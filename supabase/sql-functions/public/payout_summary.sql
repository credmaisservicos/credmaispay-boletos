CREATE OR REPLACE FUNCTION public.payout_summary(p_store_id uuid DEFAULT NULL::uuid) RETURNS TABLE(status text, payout_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
declare
  v_scope uuid := private.summary_store_scope(p_store_id);
begin
  if not (select private.is_operator()) and not (select private.store_can('repasses_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  return query
  select labels.s, count(p.id), coalesce(sum(p.amount_cents), 0)::bigint
  from (values ('awaiting_approval'), ('pending'), ('processing'), ('completed'), ('failed')) as labels(s)
  left join public.store_payouts p on p.status = labels.s
    and ((v_scope is null and (select private.is_operator())) or p.store_id = v_scope)
  group by labels.s;
end;
$$;

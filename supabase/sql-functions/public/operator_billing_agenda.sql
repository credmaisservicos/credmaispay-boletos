CREATE OR REPLACE FUNCTION public.operator_billing_agenda(p_from date, p_store_id uuid DEFAULT NULL::uuid) RETURNS TABLE(due_on date, installment_count bigint, amount_cents bigint)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;

  return query
  select i.due_on, count(*), sum(i.amount_cents)::bigint
  from public.installments i
  where i.due_on between p_from and p_from + 34
    and i.status not in ('paid', 'cancelled')
    and (p_store_id is null or i.store_id = p_store_id)
  group by i.due_on;
end;
$$;

CREATE OR REPLACE FUNCTION public.store_customer_preapprovals(p_customer_ids uuid[]) RETURNS TABLE(customer_id uuid, amount_cents bigint, max_installments smallint, valid_until date)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  if not (select private.is_operator()) and not (select private.store_can('clientes_ler')) then raise exception 'access denied' using errcode = '42501'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if coalesce(cardinality(p_customer_ids), 0) > 500 then raise exception 'too many customers' using errcode = '22023'; end if;
  return query
    select c.id, p.amount_cents, p.max_installments, p.valid_until
    from public.customers c
    join public.cpf_preapprovals p on p.cpf = c.cpf and p.revoked_at is null and p.valid_until >= (now() at time zone 'America/Sao_Paulo')::date
    where c.store_id = v_store and c.id = any (p_customer_ids);
end; $$;

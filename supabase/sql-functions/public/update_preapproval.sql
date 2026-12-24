CREATE OR REPLACE FUNCTION public.update_preapproval(p_id uuid, p_amount_cents bigint, p_max_installments smallint, p_valid_until date) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if coalesce(p_amount_cents, 0) not between 100 and 100000000 or (p_max_installments is not null and p_max_installments not between 1 and 24)
     or p_valid_until is null or p_valid_until < (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'invalid preapproval' using errcode = '22023';
  end if;
  update public.cpf_preapprovals set amount_cents = p_amount_cents, max_installments = p_max_installments, valid_until = p_valid_until,
    reminded_at = case when valid_until is distinct from p_valid_until then null else reminded_at end
  where id = p_id and revoked_at is null;
  if not found then raise exception 'preapproval not found' using errcode = 'P0002'; end if;
end$$;

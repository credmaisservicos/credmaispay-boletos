CREATE OR REPLACE FUNCTION public.operator_preapproval_campaign(p_store_id uuid, p_after uuid DEFAULT NULL::uuid) RETURNS TABLE(id uuid, cpf text, full_name text, phone text, amount_cents bigint, max_installments smallint, valid_until date)
    LANGUAGE plpgsql STABLE
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) then raise exception 'credit access required' using errcode = '42501'; end if;
  return query
  select p.id, p.cpf, person.full_name, person.phone, p.amount_cents, p.max_installments, p.valid_until
  from public.cpf_preapprovals p
  cross join lateral (select c.store_id, c.full_name, c.phone from public.customers c where c.cpf = p.cpf order by c.created_at, c.id limit 1) person
  where p.revoked_at is null and p.valid_until >= (now() at time zone 'America/Sao_Paulo')::date
    and person.store_id = p_store_id and (p_after is null or p.id > p_after)
  order by p.id limit 1000;
end
$$;

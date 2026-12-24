CREATE OR REPLACE FUNCTION public.store_company_preapproval_list() RETURNS TABLE(id uuid, name text, cnpj text, phone text, amount_cents bigint, valid_until date)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  if v_store is null or not coalesce((select private.store_can('clientes_ler')), false) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  return query
  select c.id, c.name, c.cnpj, c.phone, c.preapproval_cents, c.preapproval_valid_until
  from public.store_company_contacts c
  where c.store_id = v_store and c.preapproval_cents is not null
    and c.preapproval_valid_until >= (now() at time zone 'America/Sao_Paulo')::date
    and ((select private.store_sees_all()) or c.created_by = (select auth.uid()))
  order by c.preapproval_cents desc, c.name, c.id
  limit 500;
end;
$$;

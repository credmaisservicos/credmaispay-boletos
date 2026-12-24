CREATE OR REPLACE FUNCTION public.store_preapproval_list() RETURNS TABLE(customer_id uuid, full_name text, phone text, amount_cents bigint, max_installments smallint, valid_until date)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_store uuid := (select private.current_store_id());
  v_all boolean := (select private.store_sees_all());
begin
  if v_store is null or not coalesce((select private.store_can('clientes_ler')), false) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  return query
  select c.id, c.full_name, c.phone, p.amount_cents, p.max_installments, p.valid_until
  from public.customers c
  join public.cpf_preapprovals p on p.cpf = c.cpf and p.revoked_at is null and p.valid_until >= (now() at time zone 'America/Sao_Paulo')::date
  where c.store_id = v_store and c.archived_at is null and c.full_name <> 'Titular anonimizado'
    and (v_all or c.created_by = (select auth.uid())
      or exists (select 1 from public.applications a where a.customer_id = c.id and a.store_id = v_store and a.created_by = (select auth.uid())))
  order by p.amount_cents desc, c.full_name, c.id
  limit 500;
end;
$$;

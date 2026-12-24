CREATE OR REPLACE FUNCTION public.expire_operational_deliveries() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count integer;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  -- A crashed worker may have sent the request. Never reclaim these automatically.
  update public.operational_deliveries set status = 'unknown', error_code = 'interrupted', updated_at = now()
    where status = 'sending' and updated_at < now() - interval '10 minutes';
  get diagnostics v_count = row_count;
  update public.operational_deliveries set status = 'failed', error_code = 'interrupted', claim_token = gen_random_uuid(),
    retry_after = now() + interval '1 hour', updated_at = now()
    where status = 'reserved' and updated_at < now() - interval '10 minutes';
  update public.operational_deliveries d set status = 'cancelled', error_code = 'not_applicable', updated_at = now()
    where d.status in ('pending','failed') and (
      (d.kind = 'promise' and not exists(select 1 from public.collection_contacts cc join public.sales s on s.id = cc.sale_id
        where cc.id = d.reference_id and cc.promise_status = 'open' and cc.promised_on = (now() at time zone 'America/Sao_Paulo')::date and s.status = 'active'
          and not exists(select 1 from public.collection_contacts n where n.sale_id = cc.sale_id and n.created_at > cc.created_at)
          and exists(select 1 from public.installments i where i.sale_id = cc.sale_id and i.status not in ('paid','cancelled') and i.agreement_id is null and i.due_on <= cc.promised_on)))
      or (d.kind = 'contract' and not exists(select 1 from public.sale_contracts k join public.sales s on s.id = k.sale_id
        where k.sale_id = d.reference_id and k.status = 'pending' and s.status = 'active'))
      or (d.kind = 'monthly' and d.store_id is not null and not exists(select 1 from public.stores s where s.id = d.store_id and s.active)));
  return v_count;
end; $$;

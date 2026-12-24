CREATE OR REPLACE FUNCTION public.store_update_interest(p_id uuid, p_stage text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid:=private.store_module_access('agenda_editar');
begin
  if p_stage is null or p_stage not in ('contacted','closed') then raise exception 'invalid interest stage' using errcode='22023'; end if;
  update public.customer_purchase_interests set stage=p_stage,updated_at=now() where id=p_id and store_id=v_store and stage in ('saved','contacted','quoted') and (private.store_sees_all() or exists(select 1 from public.customers c where c.store_id=v_store and c.cpf=customer_purchase_interests.cpf and private.crm_can_customer(c.id)));
  return found;
end; $$;

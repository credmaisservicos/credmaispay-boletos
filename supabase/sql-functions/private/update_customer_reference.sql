CREATE OR REPLACE FUNCTION private.update_customer_reference(p_id uuid, p_customer_id uuid, p_name text, p_phone text, p_relation text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.customers;
begin
  select * into v from public.customers where id = p_customer_id and private.crm_can_customer(id) for update;
  if not found or not private.crm_can_manage(v.store_id) then raise exception 'customer access denied' using errcode = '42501'; end if;
  update public.customer_references set name = trim(p_name), phone = p_phone, relation = p_relation where id = p_id and customer_id = v.id and store_id = v.store_id;
  if not found then raise exception 'reference not found' using errcode = 'P0002'; end if;
  insert into public.audit_events(store_id, actor_id, event_type, details)
    values (v.store_id, (select auth.uid()), 'customer.reference_updated', jsonb_build_object('customer_id',v.id,'reference_id',p_id));
end; $$;

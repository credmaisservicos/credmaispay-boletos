CREATE OR REPLACE FUNCTION public.customer_contact_locked(p_customer_id uuid) RETURNS boolean
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.customers;
begin
  select * into v from public.customers where id = p_customer_id and private.crm_can_customer(id);
  if not found or not private.crm_can_manage(v.store_id) then raise exception 'customer access denied' using errcode = '42501'; end if;
  return private.crm_contact_locked(v.cpf);
end; $$;

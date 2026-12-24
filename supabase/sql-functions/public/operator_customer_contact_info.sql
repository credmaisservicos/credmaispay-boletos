CREATE OR REPLACE FUNCTION public.operator_customer_contact_info(p_customer_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.customers;
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode = '42501'; end if;
  select * into v from public.customers where id = p_customer_id and private.crm_can_customer(id);
  if not found then raise exception 'customer access denied' using errcode = '42501'; end if;
  return jsonb_build_object('phone',v.phone,'email',v.email,'history',private.contact_change_summary(v.cpf,null,(select auth.uid())));
end; $$;

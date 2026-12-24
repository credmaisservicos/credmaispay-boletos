CREATE OR REPLACE FUNCTION public.customer_contact_info(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token); v public.customers;
begin
  if v_cpf is null then return null; end if;
  select * into v from public.customers where cpf = v_cpf order by created_at desc, id limit 1;
  if not found then return null; end if;
  return jsonb_build_object('phone',v.phone,'email',v.email,'history',private.contact_change_summary(v_cpf,encode(extensions.digest(p_token,'sha256'),'hex'),null));
end; $$;

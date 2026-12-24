CREATE OR REPLACE FUNCTION public.customer_contact_prefs(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return jsonb_build_object(
    'whatsapp', not exists (select 1 from public.contact_optouts where cpf = v_cpf and channel in ('whatsapp', 'all')),
    'email', not exists (select 1 from public.contact_optouts where cpf = v_cpf and channel in ('email', 'all')),
    'blocked_all', exists (select 1 from public.contact_optouts where cpf = v_cpf and channel = 'all'));
end; $$;

CREATE OR REPLACE FUNCTION public.customer_push_prefs(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return jsonb_build_object(
    'days_before', coalesce((select p.days_before from public.customer_push_preferences p where p.cpf = v_cpf), 3),
    'blocked_all', exists (select 1 from public.contact_optouts o where o.cpf = v_cpf and o.channel = 'all'));
end; $$;

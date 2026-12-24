CREATE OR REPLACE FUNCTION public.customer_push_unsubscribe(p_token text, p_endpoint text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and customer_cpf = v_cpf;
end; $$;

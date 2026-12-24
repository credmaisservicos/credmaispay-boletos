CREATE OR REPLACE FUNCTION public.customer_latest_request(p_token text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return (select id from public.customer_requests where cpf = v_cpf order by created_at desc limit 1);
end; $$;

CREATE OR REPLACE FUNCTION public.customer_push_subscribe(p_token text, p_endpoint text, p_p256dh text, p_auth text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_cpf text := private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return false; end if;
  insert into public.push_subscriptions (endpoint, p256dh, auth, user_id, customer_cpf, area, store_id)
  values (p_endpoint, p_p256dh, p_auth, null, v_cpf, 'customer', null)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, user_id = null,
    customer_cpf = excluded.customer_cpf, area = 'customer', store_id = null, failures = 0;
  return true;
end; $$;

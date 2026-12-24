CREATE OR REPLACE FUNCTION private.customer_code_daily_locked(p_cpf text) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists(select 1 from public.customer_login_codes where cpf=p_cpf and created_at>now()-interval '2 days' and daily_locked_until>now());
$$;

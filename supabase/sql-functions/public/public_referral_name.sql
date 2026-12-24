CREATE OR REPLACE FUNCTION public.public_referral_name(p_code text) RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select split_part(trim(coalesce(
    (select c.full_name from public.customers c where c.cpf = rc.cpf order by c.created_at desc limit 1), 'Cliente')), ' ', 1)
  from public.customer_referral_codes rc
  where rc.code = upper(p_code) and (select s.referral_enabled from public.platform_settings s where s.singleton)
$$;

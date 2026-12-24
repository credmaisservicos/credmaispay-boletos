CREATE OR REPLACE FUNCTION public.public_referral_program() RETURNS text
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select coalesce(s.referral_benefit_text, 'Indique um amigo') from public.platform_settings s where s.singleton and s.referral_enabled
$$;

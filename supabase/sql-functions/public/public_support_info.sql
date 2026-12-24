CREATE OR REPLACE FUNCTION public.public_support_info() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('phone', support_phone, 'email', support_email, 'hours_start', hours_start, 'hours_end', hours_end, 'hours_days', hours_days)
  from public.platform_settings where singleton
$$;

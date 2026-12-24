CREATE OR REPLACE FUNCTION public.mfa_message_target(p_user uuid) RETURNS TABLE(phone text, channel text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select f.phone, coalesce((select c.channel from public.mfa_channel_choices c where c.user_id = p_user), 'whatsapp')
  from auth.mfa_factors f where f.user_id = p_user and f.factor_type = 'phone' and f.phone is not null
  order by f.created_at desc limit 1;
$$;

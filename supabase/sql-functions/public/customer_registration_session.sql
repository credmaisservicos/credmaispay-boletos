CREATE OR REPLACE FUNCTION public.customer_registration_session(p_session_hash text) RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select jsonb_build_object('name', r.full_name, 'store', s.name, 'slug', s.slug, 'active', s.active,
    'today', (now() at time zone 'America/Sao_Paulo')::date)
  from private.customer_registration_challenges c
    join public.customer_registrations r on r.id = c.registration_id
    join public.stores s on s.id = r.store_id
  where c.session_hash = p_session_hash and c.expires_at > now()
$$;

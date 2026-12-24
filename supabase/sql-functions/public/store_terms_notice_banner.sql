CREATE OR REPLACE FUNCTION public.store_terms_notice_banner() RETURNS jsonb
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select jsonb_build_object('version',n->>'version','effective_on',n->>'effective_on')
    from public.store_terms_upcoming_notice() n where n is not null);
$$;

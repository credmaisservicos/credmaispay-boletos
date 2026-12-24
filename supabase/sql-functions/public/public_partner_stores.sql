CREATE OR REPLACE FUNCTION public.public_partner_stores() RETURNS TABLE(name text, city text, state text, segment text, slug text, whatsapp text)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select s.name, s.city, s.state, s.segment, s.slug, coalesce(nullif(s.whatsapp, ''), s.phone)
  from public.stores s where s.active and s.slug not like 'loja-teste-qa-%' order by s.state, s.city, s.name
$$;

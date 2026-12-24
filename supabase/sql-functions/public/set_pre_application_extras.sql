CREATE OR REPLACE FUNCTION public.set_pre_application_extras(p_id uuid, p_source text, p_visit text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.pre_applications
  set source = nullif(substring(lower(coalesce(p_source, '')) from '^[a-z0-9_-]{0,40}'), ''),
      preferred_visit = nullif(left(trim(coalesce(p_visit, '')), 60), '')
  where id = p_id;
end $$;

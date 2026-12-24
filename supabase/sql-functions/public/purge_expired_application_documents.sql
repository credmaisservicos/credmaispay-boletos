CREATE OR REPLACE FUNCTION public.purge_expired_application_documents(p_limit integer DEFAULT 200) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  return 0;
end $$;

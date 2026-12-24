CREATE OR REPLACE FUNCTION public.contract_identity_artifacts_for_cleanup(p_limit integer) RETURNS SETOF text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_limit is null or p_limit not between 1 and 1000 then raise exception 'invalid cleanup limit' using errcode = '22023'; end if;
  return query select o.name from storage.objects o where false;
end;
$$;

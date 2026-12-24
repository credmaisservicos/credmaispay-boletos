CREATE OR REPLACE FUNCTION public.auto_approve_application(p_application_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if exists(select 1 from public.applications where id=p_application_id and buyer_company is not null) then return 'revisao_pj'; end if;
  return private.auto_approve_personal_application(p_application_id);
end; $$;

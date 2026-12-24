CREATE OR REPLACE FUNCTION public.application_external_spend(p_application_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('credit')) and (select auth.role()) is distinct from 'service_role' then raise exception 'operator access required' using errcode = '42501'; end if;
  return private.application_external_spend(p_application_id);
end; $$;

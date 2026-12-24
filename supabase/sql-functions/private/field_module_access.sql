CREATE OR REPLACE FUNCTION private.field_module_access(p_team uuid, p_owner uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select exists(select 1 from public.field_agents a where a.user_id=(select private.current_field_agent()) and
 ((a.kind='coordinator' and a.user_id=p_team) or (a.user_id=p_owner and coalesce(a.coordinator_id,a.user_id)=p_team)))
$$;

CREATE OR REPLACE FUNCTION private.field_can_see(p_agent uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_agent is not null and (select private.current_field_agent()) is not null and (
    p_agent = (select auth.uid())
    or exists (select 1 from public.field_agents a where a.user_id = p_agent and a.coordinator_id = (select auth.uid()))
  )
$$;

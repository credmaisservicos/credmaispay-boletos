CREATE OR REPLACE FUNCTION private.current_field_agent() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select a.user_id from public.field_agents a
  join public.user_memberships m on m.user_id = a.user_id and m.role = 'field_agent' and m.active
  where a.user_id = (select auth.uid()) and a.active and (select private.mfa_satisfied())
$$;

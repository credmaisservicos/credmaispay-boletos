CREATE OR REPLACE FUNCTION private.is_network_branch_manager(p_user_id uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (select 1 from public.network_branch_team_managers(null) g where g.user_id = p_user_id)
$$;

CREATE OR REPLACE FUNCTION public.can_edit_delegated_branch_team() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select (select private.delegated_branch_team_matrix()) is not null;
$$;

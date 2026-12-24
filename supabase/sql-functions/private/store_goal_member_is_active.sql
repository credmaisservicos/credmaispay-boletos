CREATE OR REPLACE FUNCTION private.store_goal_member_is_active(p_store uuid, p_person uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_store=(select private.current_store_id()) and (select private.is_store_admin())
    and exists(select 1 from private.store_reporting_team(p_store) t where t.user_id=p_person and t.active);
$$;

CREATE OR REPLACE FUNCTION private.assert_active_operator(p_user uuid) RETURNS void
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if p_user is not null and not exists (select 1 from public.user_memberships where user_id = p_user and role = 'operator' and active) then
    raise exception 'assignee must be an active operator' using errcode = '22023';
  end if;
end$$;

CREATE OR REPLACE FUNCTION public.network_staff_controls(p_users uuid[]) RETURNS TABLE(user_id uuid, last_sign_in_at timestamp with time zone, blocked_here boolean, works_outside boolean)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select m.user_id, u.last_sign_in_at, m.network_blocked_at is not null, private.works_outside_network(m.user_id)
  from public.user_memberships m join auth.users u on u.id = m.user_id
  where m.user_id = any(p_users[1:100]) and private.network_staff_eligible(m.user_id, private.network_root_id())
$$;

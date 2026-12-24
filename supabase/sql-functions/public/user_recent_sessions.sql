CREATE OR REPLACE FUNCTION public.user_recent_sessions(p_user_id uuid) RETURNS TABLE(created_at timestamp with time zone, refreshed_at timestamp with time zone, ip text, user_agent text)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query select s.created_at, coalesce(s.refreshed_at::timestamptz, s.updated_at), host(s.ip), left(s.user_agent, 200)
    from auth.sessions s where s.user_id = p_user_id order by s.created_at desc limit 10;
end; $$;

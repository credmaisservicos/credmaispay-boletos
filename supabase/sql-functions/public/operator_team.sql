CREATE OR REPLACE FUNCTION public.operator_team() RETURNS TABLE(user_id uuid, email text, operator_role text, active boolean, last_sign_in_at timestamp with time zone, mfa_enabled boolean, created_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_column
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query
  select m.user_id, u.email::text, m.operator_role, m.active, u.last_sign_in_at,
    exists (select 1 from auth.mfa_factors f where f.user_id = m.user_id and f.status = 'verified'), m.created_at
  from public.user_memberships m join auth.users u on u.id = m.user_id
  where m.role = 'operator'
  order by m.created_at;
end;
$$;

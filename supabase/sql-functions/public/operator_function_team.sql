CREATE OR REPLACE FUNCTION public.operator_function_team() RETURNS TABLE(user_id uuid, email text, operator_function text, active boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  return query select m.user_id,u.email::text,m.operator_function,m.active
  from public.user_memberships m join auth.users u on u.id=m.user_id where m.role='operator_function' order by m.created_at,m.user_id;
end $$;

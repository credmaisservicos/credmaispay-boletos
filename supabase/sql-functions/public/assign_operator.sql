CREATE OR REPLACE FUNCTION public.assign_operator(p_user_id uuid, p_operator_role text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_operator_role not in ('admin', 'analyst', 'finance') then raise exception 'invalid role' using errcode = '22023'; end if;
  if exists (select 1 from public.user_memberships where user_id = p_user_id and role <> 'operator') then
    raise exception 'user belongs to a store' using errcode = '23505';
  end if;
  insert into public.user_memberships (user_id, role, operator_role, active)
  values (p_user_id, 'operator', p_operator_role, true)
  on conflict (user_id) do update set operator_role = excluded.operator_role, active = true;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'operator.assigned', jsonb_build_object('user_id', p_user_id, 'operator_role', p_operator_role));
end;
$$;

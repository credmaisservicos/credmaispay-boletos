CREATE OR REPLACE FUNCTION public.set_operator_access(p_user_id uuid, p_operator_role text, p_active boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_operator_role not in ('admin', 'analyst', 'finance') or p_active is null then raise exception 'invalid role' using errcode = '22023'; end if;
  update public.user_memberships set operator_role = p_operator_role, active = p_active
  where user_id = p_user_id and role = 'operator';
  if not found then raise exception 'operator not found' using errcode = 'P0002'; end if;
  -- Never leave the platform without an active admin.
  if not exists (select 1 from public.user_memberships where role = 'operator' and operator_role = 'admin' and active) then
    raise exception 'at least one active admin is required' using errcode = '22023';
  end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (null, (select auth.uid()), 'operator.access_changed', jsonb_build_object('user_id', p_user_id, 'operator_role', p_operator_role, 'active', p_active));
end;
$$;

CREATE OR REPLACE FUNCTION public.set_operator_function_access(p_user_id uuid, p_function text, p_active boolean) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_user_id is null or p_function is null or p_function not in ('collection','support','auditor') or p_active is null then
    raise exception 'invalid operator function' using errcode='22023'; end if;
  insert into public.user_memberships as m(user_id,role,operator_function,active)
  values(p_user_id,'operator_function',p_function,p_active)
  on conflict(user_id) do update set operator_function=excluded.operator_function,active=excluded.active
    where m.role='operator_function';
  if not found then raise exception 'user already has another membership' using errcode='23505'; end if;
  insert into public.audit_events(actor_id,event_type,details)
  values((select auth.uid()),'operator.function_access_changed',jsonb_build_object('user_id',p_user_id,'function',p_function,'active',p_active));
  return true;
end $$;

CREATE OR REPLACE FUNCTION public.reset_user_mfa(p_user_id uuid) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count integer; v_store uuid;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_user_id = (select auth.uid()) then raise exception 'cannot reset your own factors here' using errcode = '22023'; end if;
  if not exists (select 1 from public.user_memberships where user_id = p_user_id) then raise exception 'user not found' using errcode = '22023'; end if;
  select store_id into v_store from public.user_memberships where user_id = p_user_id limit 1;
  delete from auth.mfa_factors where user_id = p_user_id;
  get diagnostics v_count = row_count;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (v_store, (select auth.uid()), 'user.mfa_reset', jsonb_build_object('target_user_id', p_user_id, 'factors', v_count));
  return v_count;
end; $$;

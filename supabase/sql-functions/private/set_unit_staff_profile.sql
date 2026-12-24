CREATE OR REPLACE FUNCTION private.set_unit_staff_profile(p_user_id uuid, p_store_id uuid, p_profile text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_member public.user_memberships; v_here record;
begin
  perform private.assert_unit_admin(p_store_id); perform private.assert_primary_unit_admin();
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  if p_profile is null or p_profile not in ('gerente', 'vendedor', 'caixa') then raise exception 'invalid profile' using errcode = '22023'; end if;
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found then return 'not_found'; end if;
  select * into v_here from private.unit_staff_role(p_user_id, p_store_id);
  if not found or v_here.role <> 'store_staff' then return 'not_found'; end if;
  if v_here.is_first then
    update public.user_memberships set staff_profile = p_profile where user_id = p_user_id;
    update public.store_branch_access set staff_profile = p_profile where user_id = p_user_id and store_id = p_store_id;
  else update public.store_branch_access set staff_profile = p_profile where user_id = p_user_id and store_id = p_store_id; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (p_store_id, (select auth.uid()), 'store.unit_staff_profile', jsonb_build_object('target_user_id', p_user_id, 'staff_profile', p_profile));
  return 'ok';
end; $$;

CREATE OR REPLACE FUNCTION private.revoke_unit_staff_access(p_user_id uuid, p_store_id uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_member public.user_memberships; v_here record; v_next public.store_branch_access;
begin
  perform private.assert_unit_admin(p_store_id); perform private.assert_primary_unit_admin();
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found then return 'already'; end if;
  select * into v_here from private.unit_staff_role(p_user_id, p_store_id);
  if not found then return 'already'; end if;
  if v_here.role <> 'store_staff' then return 'not_staff'; end if;
  if v_here.is_first then
    select l.* into v_next from public.store_branch_access l join public.stores s on s.id = l.store_id and s.active where l.user_id = p_user_id and l.store_id <> p_store_id order by l.created_at, l.store_id limit 1;
    if not found then return 'only_unit'; end if;
    update public.user_memberships set store_id = v_next.store_id, role = v_next.role, staff_profile = v_next.staff_profile, staff_permissions = coalesce(v_next.staff_permissions, '{}'::jsonb) where user_id = p_user_id;
  end if;
  delete from public.store_branch_access where user_id = p_user_id and store_id = p_store_id;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (p_store_id, (select auth.uid()), 'store.unit_staff_revoked', jsonb_build_object('target_user_id', p_user_id, 'was_first_unit', v_here.is_first, 'moved_to', case when v_here.is_first then v_next.store_id end));
  return 'ok';
end; $$;

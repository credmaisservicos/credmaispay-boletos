CREATE OR REPLACE FUNCTION private.remove_network_staff(p_user_id uuid, p_store_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_root uuid := private.network_root_id();
  v_member public.user_memberships;
  v_next public.store_branch_access;
  v_remove uuid[];
begin
  if v_root is null then raise exception 'network administrator required' using errcode = '42501'; end if;
  select array_agg(n.store_id) into v_remove from public.my_store_network() n
  where p_store_id is null or n.store_id = p_store_id;
  if v_remove is null then raise exception 'unit outside network' using errcode = '42501'; end if;

  perform pg_advisory_xact_lock(hashtextextended('network-staff:' || p_user_id::text, 0));
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found or not private.network_staff_eligible(p_user_id, v_root) then return; end if;
  if v_member.store_id = any(v_remove) and coalesce(v_member.network_staff_state not in ('removed', 'removed_suspended'), true) then
    select l.* into v_next from public.store_branch_access l join public.stores s on s.id = l.store_id
    where l.user_id = p_user_id and l.role = 'store_staff' and l.store_id <> all(v_remove)
    order by s.active desc, l.created_at, l.store_id limit 1;
    if v_next.store_id is not null then
      update public.user_memberships set store_id = v_next.store_id, staff_profile = v_next.staff_profile,
        staff_permissions = v_next.staff_permissions where user_id = p_user_id;
      delete from public.store_branch_access where user_id = p_user_id and store_id = v_next.store_id;
    else
      update public.user_memberships set active = false,
        network_staff_state = case when not v_member.active and v_member.network_staff_state is distinct from 'pending'
          then 'removed_suspended' else 'removed' end
      where user_id = p_user_id;
    end if;
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (v_member.store_id, (select auth.uid()), 'store.network_staff_removed',
      jsonb_build_object('target_user_id', p_user_id, 'before', jsonb_build_object(
        'profile', v_member.staff_profile, 'permissions', v_member.staff_permissions, 'active', v_member.active,
        'state', v_member.network_staff_state), 'after', null, 'default_unit', v_next.store_id));
  end if;
  with removed as (
    delete from public.store_branch_access l
    where l.user_id = p_user_id and l.store_id = any(v_remove) and l.role = 'store_staff'
    returning l.*
  )
  insert into public.audit_events (store_id, actor_id, event_type, details)
  select r.store_id, (select auth.uid()), 'store.network_staff_removed',
    jsonb_build_object('target_user_id', p_user_id, 'before', jsonb_build_object(
      'profile', r.staff_profile, 'permissions', r.staff_permissions, 'active', v_member.active,
      'state', v_member.network_staff_state), 'after', null)
  from removed r where r.store_id <> v_member.store_id;
end;
$$;

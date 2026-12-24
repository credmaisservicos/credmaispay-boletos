CREATE OR REPLACE FUNCTION private.assign_store_staff(p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store_id uuid := (select private.current_store_id()); v_existing public.user_memberships;
begin
  perform private.assert_primary_unit_admin();
  if not exists (select 1 from public.stores where id = v_store_id and active) then raise exception 'active store required' using errcode = 'P0002'; end if;
  select * into v_existing from public.user_memberships where user_id = p_user_id for update;
  if found and (v_existing.role <> 'store_staff' or v_existing.store_id is distinct from v_store_id) then raise exception 'user belongs to another store or role' using errcode = '23505'; end if;
  insert into public.user_memberships (user_id, store_id, role, active) values (p_user_id, v_store_id, 'store_staff', true)
  on conflict (user_id) do update set active = true
    where user_memberships.store_id = excluded.store_id and user_memberships.role = 'store_staff';
  if not found then raise exception 'user belongs to another store or role' using errcode = '23505'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store_id, (select auth.uid()), 'store.member_assigned', jsonb_build_object('target_user_id', p_user_id, 'role', 'store_staff', 'by', 'store_admin'));
end; $$;

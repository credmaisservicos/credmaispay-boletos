CREATE OR REPLACE FUNCTION public.assign_store_membership(p_user_id uuid, p_store_id uuid, p_role text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_role not in ('store_admin', 'store_staff') then
    raise exception 'invalid store role' using errcode = '22023';
  end if;
  if not exists (select 1 from public.stores where id = p_store_id and active) then
    raise exception 'active store required' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.user_memberships where user_id = p_user_id and role = 'operator') then
    raise exception 'an operator cannot be assigned to a store' using errcode = '22023';
  end if;
  if exists (select 1 from public.user_memberships where user_id = p_user_id and store_id is distinct from p_store_id) then
    raise exception 'user is already assigned to another store' using errcode = '23505';
  end if;
  insert into public.user_memberships (user_id, store_id, role, active)
  values (p_user_id, p_store_id, p_role, true)
  on conflict (user_id) do update set role = excluded.role, active = true;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.member_assigned', jsonb_build_object('target_user_id', p_user_id, 'role', p_role));
end;
$$;

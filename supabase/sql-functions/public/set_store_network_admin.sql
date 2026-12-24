CREATE OR REPLACE FUNCTION public.set_store_network_admin(p_store_id uuid, p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_previous uuid;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator admin required' using errcode = '42501'; end if;
  perform 1 from public.stores s where s.id = p_store_id and s.parent_store_id is null for update;
  if not found then raise exception 'matrix not found' using errcode = 'P0002'; end if;
  select n.user_id into v_previous from private.store_network_admins n where n.store_id = p_store_id;
  if p_user_id is not null then
    if not exists (select 1 from public.stores s where s.id = p_store_id and s.active)
      or not exists (select 1 from public.stores b where b.parent_store_id = p_store_id and b.active)
      or not exists (select 1 from public.user_memberships m where m.user_id = p_user_id
        and m.store_id = p_store_id and m.role = 'store_admin' and m.active) then
      raise exception 'active matrix and direct administrator required' using errcode = '22023';
    end if;
    insert into private.store_network_admins (store_id, user_id) values (p_store_id, p_user_id)
    on conflict (store_id) do update set user_id = excluded.user_id;
  else
    delete from private.store_network_admins where store_id = p_store_id;
  end if;
  if v_previous is distinct from p_user_id then
    insert into public.audit_events (store_id, actor_id, event_type, details)
    values (p_store_id, (select auth.uid()), 'store.network_admin_changed',
      jsonb_build_object('previous_user_id', v_previous, 'target_user_id', p_user_id));
  end if;
end;
$$;

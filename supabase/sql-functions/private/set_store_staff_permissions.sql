CREATE OR REPLACE FUNCTION private.set_store_staff_permissions(p_user_id uuid, p_permissions jsonb) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare v_store uuid := (select private.current_store_id());
begin
  perform private.assert_primary_unit_admin();
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  if p_permissions is null or jsonb_typeof(p_permissions) <> 'object'
    or (p_permissions - array['vender', 'financeiro', 'vendas_sensiveis', 'consultas', 'clientes', 'produtos']) <> '{}'::jsonb
    or jsonb_path_exists(p_permissions, '$.* ? (@.type() != "boolean")') then raise exception 'invalid permissions' using errcode = '22023'; end if;
  update public.user_memberships set staff_permissions = p_permissions where user_id = p_user_id and store_id = v_store and role = 'store_staff';
  if not found then raise exception 'staff member not found' using errcode = 'P0002'; end if;
  update public.store_branch_access set staff_permissions = p_permissions where user_id = p_user_id and store_id = v_store;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_store, (select auth.uid()), 'store.member_permissions_changed', jsonb_build_object('target_user_id', p_user_id, 'permissions', p_permissions, 'by', 'store_admin'));
end; $_$;

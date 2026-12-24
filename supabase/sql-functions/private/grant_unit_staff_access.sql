CREATE OR REPLACE FUNCTION private.grant_unit_staff_access(p_user_id uuid, p_store_id uuid, p_profile text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_member public.user_memberships; v_here record; v_eligible boolean;
begin
  perform private.assert_unit_admin(p_store_id); perform private.assert_primary_unit_admin();
  if p_user_id is null or p_user_id = (select auth.uid()) then raise exception 'cannot change own access' using errcode = '22023'; end if;
  if p_profile is null or p_profile not in ('gerente', 'vendedor', 'caixa') then raise exception 'invalid profile' using errcode = '22023'; end if;
  select * into v_member from public.user_memberships where user_id = p_user_id for update;
  if not found or v_member.role not in ('store_admin', 'store_staff') then return 'not_eligible'; end if;
  select exists (select 1 from private.administered_units() a cross join lateral private.unit_staff_role(p_user_id, a.store_id) r where a.store_id <> p_store_id and r.role = 'store_staff') into v_eligible;
  if not v_eligible then return 'not_eligible'; end if;
  if not v_member.active then return 'inactive'; end if;
  select * into v_here from private.unit_staff_role(p_user_id, p_store_id);
  if found then return case when v_here.role = 'store_staff' then 'already' else 'not_eligible' end; end if;
  insert into public.store_branch_access (user_id, store_id, role, staff_profile, staff_permissions, created_by)
  values (p_user_id, p_store_id, 'store_staff', p_profile, '{}'::jsonb, (select auth.uid())) on conflict (user_id, store_id) do nothing;
  if not found then return 'already'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (p_store_id, (select auth.uid()), 'store.unit_staff_granted', jsonb_build_object('target_user_id', p_user_id, 'staff_profile', p_profile));
  return 'ok';
end; $$;

CREATE OR REPLACE FUNCTION private.set_store_staff_profile(p_user_id uuid, p_profile text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid := (select private.current_store_id());
begin
  perform private.assert_primary_unit_admin();
  if p_profile is not null and p_profile not in ('gerente', 'vendedor', 'caixa') then raise exception 'invalid profile' using errcode = '22023'; end if;
  update public.user_memberships set staff_profile = p_profile where user_id = p_user_id and store_id = v_store and role = 'store_staff';
  if not found then raise exception 'staff member not found' using errcode = 'P0002'; end if;
  update public.store_branch_access set staff_profile = p_profile where user_id = p_user_id and store_id = v_store;
end; $$;

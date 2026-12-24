CREATE OR REPLACE FUNCTION public.grant_branch_access(p_email text, p_store_id uuid, p_role text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_user uuid; v_member public.user_memberships;
begin
  if not (select private.operator_can('settings')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_role not in ('store_admin', 'store_staff') then return 'invalid'; end if;
  select id into v_user from auth.users where lower(email) = lower(trim(p_email));
  if v_user is null then return 'user_not_found'; end if;
  select * into v_member from public.user_memberships where user_id = v_user;
  if not found or v_member.role not in ('store_admin', 'store_staff') then return 'not_store_user'; end if;
  if not exists (select 1 from public.stores where id = p_store_id) then return 'invalid'; end if;
  -- The store the user already works in also becomes a branch link, so they can switch back.
  insert into public.store_branch_access (user_id, store_id, role, staff_profile, staff_permissions, created_by)
  values (v_user, v_member.store_id, v_member.role, v_member.staff_profile, v_member.staff_permissions, (select auth.uid())) on conflict (user_id, store_id) do nothing;
  insert into public.store_branch_access (user_id, store_id, role, created_by)
  values (v_user, p_store_id, p_role, (select auth.uid()))
  on conflict (user_id, store_id) do update set role = excluded.role, staff_profile = null, staff_permissions = '{}'::jsonb;
  return 'ok';
end; $$;

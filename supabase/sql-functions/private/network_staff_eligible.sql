CREATE OR REPLACE FUNCTION private.network_staff_eligible(p_user_id uuid, p_root uuid) RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select p_root is not null and p_user_id is distinct from (select auth.uid()) and exists (
    select 1 from auth.users u
    left join public.user_memberships m on m.user_id = u.id
    where u.id = p_user_id and u.deleted_at is null and not u.is_anonymous
      and not exists (
        select 1 from public.store_branch_access l where l.user_id = u.id and l.role = 'store_admin'
      )
      and (
        (m.user_id is null and not u.is_sso_user and u.raw_app_meta_data->>'store_network_invite' = p_root::text
          and u.email_confirmed_at is null and u.last_sign_in_at is null)
        or (m.role = 'store_staff' and exists (
          select 1 from public.my_store_network() n
          where n.store_id = m.store_id or exists (
            select 1 from public.store_branch_access l where l.user_id = u.id and l.store_id = n.store_id and l.role = 'store_staff'
          )
        ))
      )
  )
$$;

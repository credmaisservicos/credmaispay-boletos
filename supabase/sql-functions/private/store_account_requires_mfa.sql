CREATE OR REPLACE FUNCTION private.store_account_requires_mfa() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select exists (
    select 1 from public.user_memberships m
    where m.user_id=(select auth.uid()) and m.active and (
      m.role='store_admin' or (m.role='store_staff' and exists (
        select 1 from public.store_branch_access b join public.stores s on s.id=b.store_id
        where b.user_id=m.user_id and b.role='store_admin' and s.active
      ))
    )
  );
$$;

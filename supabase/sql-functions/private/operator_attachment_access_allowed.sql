CREATE OR REPLACE FUNCTION private.operator_attachment_access_allowed() RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  select (select private.is_operator())
    and exists (
      select 1
      from public.user_memberships m
      where m.user_id = (select auth.uid())
        and m.active
        and m.role = 'operator'
        and m.operator_role in ('admin', 'analyst', 'finance')
    )
    and not (select public.store_access_terms_required());
$$;

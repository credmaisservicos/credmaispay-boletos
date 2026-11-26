create function private.store_account_requires_mfa()
returns boolean language sql stable security definer set search_path='' as $$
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
revoke all on function private.store_account_requires_mfa() from public,anon,authenticated,service_role;

create function public.store_owner_mfa_required()
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select auth.jwt()->>'aal'),'')<>'aal2' and (select private.store_account_requires_mfa());
$$;
revoke all on function public.store_owner_mfa_required() from public,anon;
grant execute on function public.store_owner_mfa_required() to authenticated;

create or replace function private.mfa_satisfied()
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select auth.jwt()->>'aal'),'')='aal2'
    or (
      not exists(select 1 from public.user_memberships m where m.user_id=(select auth.uid()) and m.role='operator' and m.active)
      and not (select private.store_account_requires_mfa())
      and not exists(select 1 from auth.mfa_factors f where f.user_id=(select auth.uid()) and f.status='verified')
    );
$$;

notify pgrst,'reload schema';

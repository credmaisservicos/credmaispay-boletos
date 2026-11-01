-- Two-factor authentication (TOTP): a user with a verified factor only gets access with a session
-- verified by the second factor (JWT aal2). Enforced in the access helpers used by every policy and
-- RPC, so a password-only token cannot read or change data through the API either.

create function private.mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    or not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = (select auth.uid()) and f.status = 'verified'
    )
$$;

create or replace function private.current_store_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.store_id
  from public.user_memberships as m
  where m.user_id = (select auth.uid())
    and m.active
    and m.role in ('store_admin', 'store_staff')
    and exists (select 1 from public.stores s where s.id = m.store_id and s.active)
    and (select private.mfa_satisfied())
  limit 1
$$;

create or replace function private.is_operator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_memberships as m
    where m.user_id = (select auth.uid()) and m.active and m.role = 'operator'
  ) and (select private.mfa_satisfied())
$$;

create or replace function private.is_store_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_memberships as m
    where m.user_id = (select auth.uid()) and m.active and m.role = 'store_admin'
  ) and (select private.mfa_satisfied())
$$;

revoke all on function private.mfa_satisfied() from public;
grant execute on function private.mfa_satisfied() to authenticated;

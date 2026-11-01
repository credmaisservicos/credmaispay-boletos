-- "Require 2FA for operators": when the admin turns it on, an operator without a verified factor is
-- treated as not having access by every policy and RPC (same helper used by the 2FA rule), until the
-- operator enrolls a factor in Minha conta and signs in with it.

create or replace function private.mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.jwt() ->> 'aal'), '') = 'aal2'
    or (
      not exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified')
      and not (
        exists (select 1 from public.platform_settings s where s.singleton and s.require_operator_mfa)
        and exists (select 1 from public.user_memberships m where m.user_id = (select auth.uid()) and m.role = 'operator')
      )
    )
$$;

-- Whether the current operator must enroll 2FA before using the panel (readable even while locked out).
create function public.operator_mfa_required()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_settings s where s.singleton and s.require_operator_mfa)
    and coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2'
    and exists (select 1 from public.user_memberships m where m.user_id = (select auth.uid()) and m.role = 'operator')
$$;
revoke all on function public.operator_mfa_required() from public, anon;
grant execute on function public.operator_mfa_required() to authenticated;

-- The admin turning the rule on must already be using 2FA (no self lock-out).
create or replace function public.set_service_hours(p_start integer, p_end integer, p_days integer[], p_require_mfa boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_start not between 0 and 23 or p_end not between 1 and 24 or p_end <= p_start or cardinality(coalesce(p_days, '{}')) > 7 then
    raise exception 'invalid hours' using errcode = '22023';
  end if;
  if coalesce(p_require_mfa, false) and coalesce((select auth.jwt() ->> 'aal'), '') <> 'aal2' then
    raise exception 'enable 2FA on your own account first' using errcode = '28000';
  end if;
  update public.platform_settings set hours_start = p_start, hours_end = p_end, hours_days = p_days::smallint[], require_operator_mfa = coalesce(p_require_mfa, false),
    updated_by = (select auth.uid()), updated_at = now() where singleton;
  insert into public.audit_events (store_id, actor_id, event_type, details) values (null, (select auth.uid()), 'platform.hours_changed', jsonb_build_object('start', p_start, 'end', p_end, 'require_mfa', p_require_mfa));
end; $$;

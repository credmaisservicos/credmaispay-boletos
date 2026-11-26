update public.platform_settings set require_operator_mfa=true where singleton and not require_operator_mfa;
alter table public.platform_settings alter column require_operator_mfa set default true;
alter table public.platform_settings add constraint platform_operator_mfa_mandatory check (require_operator_mfa);

create or replace function private.mfa_satisfied()
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select auth.jwt()->>'aal'),'')='aal2'
    or (
      not exists(select 1 from public.user_memberships m where m.user_id=(select auth.uid()) and m.role='operator' and m.active)
      and not exists(select 1 from auth.mfa_factors f where f.user_id=(select auth.uid()) and f.status='verified')
    );
$$;

create or replace function public.operator_mfa_required()
returns boolean language sql stable security definer set search_path='' as $$
  select coalesce((select auth.jwt()->>'aal'),'')<>'aal2'
    and exists(select 1 from public.user_memberships m where m.user_id=(select auth.uid()) and m.role='operator' and m.active);
$$;

-- Retain the RPC signature for existing callers. Service-hour changes cannot turn off MFA.
create or replace function public.set_service_hours(p_start integer,p_end integer,p_days integer[],p_require_mfa boolean)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode='42501'; end if;
  if p_start not between 0 and 23 or p_end not between 1 and 24 or p_end<=p_start or cardinality(coalesce(p_days,'{}'))>7 then
    raise exception 'invalid hours' using errcode='22023';
  end if;
  update public.platform_settings set hours_start=p_start,hours_end=p_end,hours_days=p_days::smallint[],
    updated_by=(select auth.uid()),updated_at=now() where singleton;
  insert into public.audit_events(store_id,actor_id,event_type,details)
  values (null,(select auth.uid()),'platform.hours_changed',jsonb_build_object('start',p_start,'end',p_end,'require_mfa',true));
end;
$$;

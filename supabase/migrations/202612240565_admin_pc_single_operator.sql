-- Generated from supabase/sql-functions by scripts/sql-function-files.mjs. Grants and drops go below by hand.

-- function: private.single_credit_operator
CREATE OR REPLACE FUNCTION private.single_credit_operator() RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select case when count(*) = 1 then (array_agg(m.user_id order by m.user_id))[1] else null end
  from public.user_memberships m
  where m.role = 'operator'
    and m.operator_role = 'admin'
    and m.active
    and m.store_id is null
$$;
-- end function: private.single_credit_operator

-- function: public.operator_credit_mode
CREATE OR REPLACE FUNCTION public.operator_credit_mode() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_operator uuid;
begin
  if not (select private.operator_can('credit')) then
    raise exception 'credit operator required' using errcode = '42501';
  end if;
  v_operator := private.single_credit_operator();
  return jsonb_build_object('single', v_operator is not null, 'operator_id', v_operator);
end;
$$;
-- end function: public.operator_credit_mode

-- function: private.auto_assign_application
CREATE OR REPLACE FUNCTION private.auto_assign_application() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_user uuid;
begin
  if new.status <> 'submitted' or (tg_op = 'UPDATE' and old.status = 'submitted') then return new; end if;
  if exists (select 1 from public.application_assignments where application_id = new.id) then return new; end if;
  v_user := private.single_credit_operator();
  if v_user is not null then
    insert into public.application_assignments (application_id, store_id, user_id, assigned_by)
    values (new.id, new.store_id, v_user, null)
    on conflict (application_id) do nothing;
    return new;
  end if;
  if not coalesce((select auto_assign_enabled from public.platform_settings where singleton), false) then return new; end if;
  select m.user_id into v_user
  from public.user_memberships m
  where m.role = 'operator' and m.active and coalesce(m.operator_role, 'admin') in ('admin', 'analyst')
  order by (select count(*) from public.application_assignments aa join public.applications a on a.id = aa.application_id
            where aa.user_id = m.user_id and a.status in ('submitted', 'in_review')), m.user_id
  limit 1;
  if v_user is not null then
    insert into public.application_assignments (application_id, store_id, user_id, assigned_by) values (new.id, new.store_id, v_user, null)
    on conflict (application_id) do nothing;
  end if;
  return new;
end$$;
-- end function: private.auto_assign_application

-- function: public.assign_application
CREATE OR REPLACE FUNCTION public.assign_application(p_application_id uuid, p_user_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_user_id is null then
    raise exception 'assignment target is required; use explicit remove action' using errcode = '22023';
  end if;
  select store_id into v_store from public.applications where id = p_application_id;
  if v_store is null then raise exception 'application not found' using errcode = '22023'; end if;
  if not exists (select 1 from public.user_memberships where user_id = p_user_id and role = 'operator' and active and coalesce(operator_role, 'admin') in ('admin', 'analyst')) then
    raise exception 'assignee must be an active credit operator' using errcode = '22023';
  end if;
  insert into public.application_assignments (application_id, store_id, user_id, assigned_by) values (p_application_id, v_store, p_user_id, (select auth.uid()))
  on conflict (application_id) do update set user_id = excluded.user_id, assigned_by = excluded.assigned_by, assigned_at = now();
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, p_application_id, (select auth.uid()), 'application.assigned', jsonb_build_object('user_id', p_user_id));
end; $$;
-- end function: public.assign_application

-- function: public.remove_application_assignment
CREATE OR REPLACE FUNCTION public.remove_application_assignment(p_application_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_store uuid;
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select store_id into v_store from public.applications where id = p_application_id;
  if v_store is null then raise exception 'application not found' using errcode = '22023'; end if;
  delete from public.application_assignments where application_id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store, p_application_id, (select auth.uid()), 'application.assignment_removed', '{}'::jsonb);
end;
$$;
-- end function: public.remove_application_assignment

revoke all on function private.single_credit_operator() from public, anon, authenticated;
revoke all on function public.operator_credit_mode() from public, anon;
grant execute on function public.operator_credit_mode() to authenticated;
revoke all on function public.remove_application_assignment(uuid) from public, anon;
grant execute on function public.remove_application_assignment(uuid) to authenticated;

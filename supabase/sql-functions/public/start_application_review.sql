CREATE OR REPLACE FUNCTION public.start_application_review(p_application_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_application public.applications;
  v_assignee uuid;
begin
  if not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select * into v_application from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status <> 'submitted' then
    raise exception 'application is not waiting for review' using errcode = '22023';
  end if;
  select user_id into v_assignee from public.application_assignments where application_id = p_application_id;
  if v_assignee is not null and v_assignee <> (select auth.uid()) and not (select private.operator_can('settings')) then
    raise exception 'assigned to another operator' using errcode = '42501';
  end if;
  update public.applications set status = 'in_review', updated_at = now() where id = p_application_id;
  insert into public.application_assignments (application_id, store_id, user_id, assigned_by)
  values (p_application_id, v_application.store_id, (select auth.uid()), (select auth.uid()))
  on conflict (application_id) do update set user_id = excluded.user_id, assigned_by = excluded.assigned_by, assigned_at = now();
  insert into public.audit_events (store_id, application_id, actor_id, event_type)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.review_started');
end;
$$;

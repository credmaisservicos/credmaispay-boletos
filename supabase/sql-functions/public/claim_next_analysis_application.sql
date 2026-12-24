CREATE OR REPLACE FUNCTION public.claim_next_analysis_application() RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_application_id uuid;
  v_store_id uuid;
  v_user_id uuid := (select auth.uid());
begin
  if not (select private.operator_can('credit')) then
    raise exception 'credit operator required' using errcode = '42501';
  end if;

  select a.id, a.store_id into v_application_id, v_store_id
  from public.applications a
  where a.status = 'submitted'
    and a.archived_at is null and a.discarded_at is null
    and not exists (select 1 from public.application_assignments ass where ass.application_id = a.id)
  order by coalesce(a.operator_priority, false) desc, coalesce(a.customer_waiting, false) desc, a.submitted_at, a.id
  for update of a skip locked
  limit 1;
  if not found then return null; end if;

  insert into public.application_assignments (application_id, store_id, user_id, assigned_by)
  values (v_application_id, v_store_id, v_user_id, v_user_id)
  on conflict (application_id) do nothing;
  if not found then return null; end if;

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_store_id, v_application_id, v_user_id, 'application.assigned',
    jsonb_build_object('user_id', v_user_id, 'source', 'next_in_queue'));
  return v_application_id;
end;
$$;

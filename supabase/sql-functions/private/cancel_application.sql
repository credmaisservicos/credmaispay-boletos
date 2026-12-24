CREATE OR REPLACE FUNCTION private.cancel_application(p_application_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_application public.applications;
  v_is_operator boolean := (select private.is_operator());
  v_store_id uuid := (select private.current_store_id());
begin
  if not v_is_operator and v_store_id is null then raise exception 'access denied' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then
    raise exception 'reason required' using errcode = '22023';
  end if;
  select * into v_application from public.applications
  where id = p_application_id and (v_is_operator or store_id = v_store_id)
  for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status not in ('draft', 'submitted', 'in_review', 'needs_information', 'approved') then
    raise exception 'application cannot be cancelled' using errcode = '22023';
  end if;
  update public.applications set status = 'cancelled', updated_at = now() where id = v_application.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, v_application.id, (select auth.uid()), 'application.cancelled',
    jsonb_build_object('reason', trim(p_reason), 'previous_status', v_application.status, 'by', case when v_is_operator then 'operator' else 'store' end));
end;
$$;

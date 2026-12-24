CREATE OR REPLACE FUNCTION public.reopen_application(p_application_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_application public.applications;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_reason is null or length(trim(p_reason)) not between 5 and 500 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_application from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status <> 'rejected' then raise exception 'only rejected applications can be reopened' using errcode = '22023'; end if;
  if v_application.updated_at < now() - interval '30 days' then raise exception 'rejection is too old to reopen' using errcode = '22023'; end if;
  update public.applications set status = 'in_review', updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.reopened', jsonb_build_object('reason', trim(p_reason)));
end; $$;

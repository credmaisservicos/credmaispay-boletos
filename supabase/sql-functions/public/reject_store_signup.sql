CREATE OR REPLACE FUNCTION public.reject_store_signup(p_request_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) not between 3 and 500 then raise exception 'invalid reason' using errcode = '22023'; end if;
  update public.store_signup_requests set status = 'rejected', reviewed_by = (select auth.uid()), reviewed_at = now(), reason = trim(p_reason)
  where id = p_request_id and status = 'pending';
  if not found then raise exception 'request not pending' using errcode = '22023'; end if;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'store.signup_rejected', jsonb_build_object('request_id', p_request_id, 'reason', trim(p_reason)));
end; $$;

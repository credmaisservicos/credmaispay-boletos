CREATE OR REPLACE FUNCTION public.finish_identity_capture(p_id uuid, p_status text, p_result jsonb, p_provider_ref text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform public.finish_identity_capture(p_id, 1, p_status, p_result, p_provider_ref);
end; $$;

CREATE OR REPLACE FUNCTION public.finish_identity_capture(p_id uuid, p_attempt integer, p_status text, p_result jsonb, p_provider_ref text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v public.application_identity_checks;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_status not in ('verified', 'failed', 'inconclusive') then raise exception 'invalid status' using errcode = '22023'; end if;
  update public.application_identity_checks set status = p_status, result = coalesce(p_result, '{}'::jsonb), provider_ref = p_provider_ref,
    finished_at = now(), lease_expires_at = null
  where id = p_id and attempts + unavailable_attempts = p_attempt and status = 'processing' and lease_expires_at > now() returning * into v;
  if not found then raise exception 'capture claim is no longer current' using errcode = '55000'; end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v.store_id, v.application_id, null, 'identity.checked', jsonb_build_object('check_id', v.id, 'status', p_status));
end; $$;

CREATE OR REPLACE FUNCTION public.renew_identity_capture_lease(p_id uuid, p_attempt integer, p_lease_ms integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_lease_ms is null or p_lease_ms not between 130000 and 300000 then raise exception 'invalid capture lease' using errcode = '22023'; end if;
  update public.application_identity_checks set lease_expires_at = now() + p_lease_ms * interval '1 millisecond'
  where id = p_id and attempts + unavailable_attempts = p_attempt and status = 'processing' and lease_expires_at > now() and expires_at > now();
  return found;
end; $$;

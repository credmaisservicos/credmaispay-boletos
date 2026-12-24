CREATE OR REPLACE FUNCTION public.release_identity_capture(p_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform public.release_identity_capture(p_id, 1);
end; $$;

CREATE OR REPLACE FUNCTION public.release_identity_capture(p_id uuid, p_attempt integer) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select public.release_identity_capture(p_id, p_attempt, false);
$$;

CREATE OR REPLACE FUNCTION public.release_identity_capture(p_id uuid, p_attempt integer, p_refund_attempt boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.application_identity_checks
  set attempts = attempts - case when p_refund_attempt is true then 1 else 0 end,
    unavailable_attempts = unavailable_attempts + case when p_refund_attempt is true then 1 else 0 end,
    status = case when expires_at <= now() then 'expired' when attempts >= 3 and p_refund_attempt is not true then 'inconclusive' else 'pending' end,
    finished_at = case when expires_at <= now() or (attempts >= 3 and p_refund_attempt is not true) then now() end,
    lease_expires_at = null,
    result = case when expires_at <= now() or (attempts >= 3 and p_refund_attempt is not true) then jsonb_build_object('reason', 'servico_indisponivel') else result end
  where id = p_id and attempts + unavailable_attempts = p_attempt and status = 'processing' and attempts > 0;
end; $$;

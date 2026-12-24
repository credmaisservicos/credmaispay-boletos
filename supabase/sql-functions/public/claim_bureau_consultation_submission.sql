CREATE OR REPLACE FUNCTION public.claim_bureau_consultation_submission(p_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.bureau_consultations set provider_request_started_at = clock_timestamp()
  where id = p_id and status = 'processando' and provider_id is null and reused_from is null and provider_request_started_at is null;
  return found;
end; $$;

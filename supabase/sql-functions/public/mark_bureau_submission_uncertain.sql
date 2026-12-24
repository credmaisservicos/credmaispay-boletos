CREATE OR REPLACE FUNCTION public.mark_bureau_submission_uncertain(p_id uuid, p_provider_id text DEFAULT NULL::text, p_sandbox boolean DEFAULT false) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_provider_id is not null and length(p_provider_id) not between 1 and 120 then
    raise exception 'invalid provider id' using errcode = '22023';
  end if;
  update public.bureau_consultations
  set provider_id = coalesce(provider_id, p_provider_id),
      sandbox = case when p_provider_id is null then sandbox else p_sandbox end,
      error_code = 'provider_submission_uncertain'
  where id = p_id and status = 'processando' and provider_request_started_at is not null
    and (provider_id is null or provider_id is not distinct from p_provider_id);
  return found;
end;
$$;

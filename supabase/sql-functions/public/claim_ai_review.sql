CREATE OR REPLACE FUNCTION public.claim_ai_review(p_application_id uuid, p_worker_id text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_count integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if exists (select 1 from public.application_ai_reviews where application_id = p_application_id)
    or not exists (select 1 from public.applications where id = p_application_id and buyer_company is null and status in ('submitted', 'in_review')) then return false; end if;
  insert into public.application_ai_review_claims as c (application_id, worker_id, claimed_at, expires_at)
  values (p_application_id, coalesce(left(nullif(p_worker_id, ''), 120), 'cron'), now(), now() + interval '10 minutes')
  on conflict (application_id) do update set worker_id = excluded.worker_id, claimed_at = excluded.claimed_at, expires_at = excluded.expires_at
    where c.expires_at <= now() and not exists (select 1 from public.application_ai_reviews r where r.application_id = p_application_id);
  get diagnostics v_count = row_count;
  return v_count = 1;
end; $$;

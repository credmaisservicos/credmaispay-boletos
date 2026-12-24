CREATE OR REPLACE FUNCTION public.release_ai_review_claim(p_application_id uuid, p_worker_id text) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO ''
    AS $$
  delete from public.application_ai_review_claims where application_id = p_application_id and worker_id = p_worker_id
$$;

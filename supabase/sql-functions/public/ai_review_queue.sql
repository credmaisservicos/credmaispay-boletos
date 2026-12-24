CREATE OR REPLACE FUNCTION public.ai_review_queue(p_limit integer DEFAULT 50) RETURNS TABLE(id uuid, store_id uuid)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select q.id, q.store_id from private.ai_review_queue_candidates q
  order by q.submitted_at nulls last, q.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

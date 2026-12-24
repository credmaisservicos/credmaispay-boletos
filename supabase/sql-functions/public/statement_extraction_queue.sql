CREATE OR REPLACE FUNCTION public.statement_extraction_queue(p_limit integer DEFAULT 40) RETURNS TABLE(id uuid, application_id uuid, store_id uuid, document_type text, file_name text, mime_type text, file_size_bytes bigint, object_path text, statement_month date, additional_statement_months date[])
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
  select q.id, q.application_id, q.store_id, q.document_type, q.file_name, q.mime_type, q.file_size_bytes,
    q.object_path, q.statement_month, q.additional_statement_months
  from private.statement_extraction_queue_candidates q
  order by q.submitted_at nulls last, q.created_at, q.id
  limit least(greatest(coalesce(p_limit, 40), 1), 200);
$$;

CREATE OR REPLACE FUNCTION public.export_store_import_error_report(p_job_id uuid) RETURNS jsonb
    LANGUAGE sql
    SET search_path TO ''
    AS $$
  select coalesce(jsonb_agg(to_jsonb(e) order by e.row_number),'[]'::jsonb)
  from public.export_store_import_errors(p_job_id) e
$$;

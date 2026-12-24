CREATE OR REPLACE FUNCTION public.operator_queue_deadline_alerts() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  return private.operator_queue_deadline_counts(now());
end $$;

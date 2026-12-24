CREATE OR REPLACE FUNCTION public.support_response_deadline(p_id uuid) RETURNS timestamp with time zone
    LANGUAGE sql STABLE
    SET search_path TO ''
    AS $$
  select private.support_response_due(t.response_waiting_since,t.priority)
  from public.support_tickets t where t.id=p_id and t.status='open';
$$;

CREATE OR REPLACE FUNCTION public.operator_deadline_summary() RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_uid uuid:=auth.uid();v jsonb;v_today timestamptz:=date_trunc('day',now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
begin
 if not private.is_operator() then raise exception 'operator required' using errcode='42501';end if;
 select jsonb_build_object(
  'overdue',count(*) filter(where due_at<now()),
  'overdue_24h',count(*) filter(where due_at<now()-interval '24 hours'),
  'today',count(*) filter(where due_at>=now() and due_at<v_today+interval '1 day')) into v
 from public.operator_tasks where done_at is null and (created_by=v_uid or assignee_id=v_uid);
 return v;
end$$;

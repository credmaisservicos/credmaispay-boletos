CREATE OR REPLACE FUNCTION public.operator_whatsapp_senders() RETURNS TABLE(instance_name text, priority smallint, created_at timestamp with time zone)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query select s.instance_name, s.priority, s.created_at
    from public.whatsapp_sender_instances s where s.priority between 1 and 2 order by s.priority;
end; $$;

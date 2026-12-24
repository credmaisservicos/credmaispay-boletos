CREATE OR REPLACE FUNCTION public.remove_operator_whatsapp_sender(p_instance_name text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_priority smallint;
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_instance_name is null or p_instance_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$' then
    raise exception 'invalid sender' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtext('credmaispay-whatsapp-senders'));
  select priority into v_priority
  from public.whatsapp_sender_instances
  where instance_name = p_instance_name
  for update;
  if not found then return false; end if;

  delete from public.whatsapp_sender_instances where instance_name = p_instance_name;
  if v_priority = 1 then
    update public.whatsapp_sender_instances set priority = 1 where priority = 2;
  end if;
  update public.whatsapp_sender_registry_state set managed = true, updated_at = now() where singleton;
  return true;
end; $_$;

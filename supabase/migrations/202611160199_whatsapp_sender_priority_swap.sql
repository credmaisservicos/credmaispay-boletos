-- Move one sender through the temporary priority before moving its counterpart.
create or replace function public.save_operator_whatsapp_sender(p_instance_name text, p_priority smallint)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
  v_current_priority smallint;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_instance_name is null or p_instance_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
    or p_priority is null or p_priority not in (1, 2) then
    raise exception 'invalid sender' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('credmaispay-whatsapp-senders'));

  select priority into v_current_priority
  from public.whatsapp_sender_instances where instance_name = p_instance_name;
  if found then
    if v_current_priority <> p_priority then
      update public.whatsapp_sender_instances set priority = 0 where instance_name = p_instance_name;
      update public.whatsapp_sender_instances set priority = v_current_priority where priority = p_priority;
      update public.whatsapp_sender_instances set priority = p_priority where instance_name = p_instance_name;
    end if;
    return;
  end if;

  select count(*) into v_count from public.whatsapp_sender_instances;
  if v_count >= 2 then raise exception 'sender limit reached' using errcode = '22023'; end if;
  update public.whatsapp_sender_instances set priority = 0 where priority = p_priority;
  insert into public.whatsapp_sender_instances (instance_name, priority, created_by)
    values (p_instance_name, p_priority, (select auth.uid()));
  update public.whatsapp_sender_instances set priority = 3 - p_priority where priority = 0;
end; $$;
revoke all on function public.save_operator_whatsapp_sender(text, smallint) from public, anon;
grant execute on function public.save_operator_whatsapp_sender(text, smallint) to authenticated;

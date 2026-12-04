create table public.whatsapp_sender_registry_state (
  singleton boolean primary key default true check (singleton),
  managed boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.whatsapp_sender_registry_state enable row level security;
revoke all on public.whatsapp_sender_registry_state from public, anon, authenticated;
insert into public.whatsapp_sender_registry_state(singleton, managed) values (true, false);

create function public.operator_whatsapp_sender_registry_managed()
returns boolean language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  return coalesce((select s.managed from public.whatsapp_sender_registry_state s where s.singleton), false);
end; $$;
revoke all on function public.operator_whatsapp_sender_registry_managed() from public, anon;
grant execute on function public.operator_whatsapp_sender_registry_managed() to authenticated;

create function public.get_whatsapp_sender_config()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'managed', coalesce((select s.managed from public.whatsapp_sender_registry_state s where s.singleton), false),
    'instance_names', coalesce((select jsonb_agg(s.instance_name order by s.priority)
      from public.whatsapp_sender_instances s where s.priority in (1, 2)), '[]'::jsonb)
  );
$$;
revoke all on function public.get_whatsapp_sender_config() from public, anon, authenticated;
grant execute on function public.get_whatsapp_sender_config() to service_role;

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
    update public.whatsapp_sender_registry_state set managed = true, updated_at = now() where singleton;
    return;
  end if;

  select count(*) into v_count from public.whatsapp_sender_instances where priority in (1, 2);
  if v_count >= 2 then raise exception 'sender limit reached' using errcode = '22023'; end if;
  update public.whatsapp_sender_instances set priority = 0 where priority = p_priority;
  insert into public.whatsapp_sender_instances (instance_name, priority, created_by)
    values (p_instance_name, p_priority, (select auth.uid()));
  update public.whatsapp_sender_instances set priority = 3 - p_priority where priority = 0;
  update public.whatsapp_sender_registry_state set managed = true, updated_at = now() where singleton;
end; $$;
revoke all on function public.save_operator_whatsapp_sender(text, smallint) from public, anon;
grant execute on function public.save_operator_whatsapp_sender(text, smallint) to authenticated;

create function public.remove_operator_whatsapp_sender(p_instance_name text)
returns boolean language plpgsql security definer set search_path = '' as $$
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
end; $$;

revoke all on function public.remove_operator_whatsapp_sender(text) from public, anon;
grant execute on function public.remove_operator_whatsapp_sender(text) to authenticated;

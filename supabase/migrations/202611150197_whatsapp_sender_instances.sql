-- At most two CredMaisPay WhatsApp senders: primary and contingency.
create table public.whatsapp_sender_instances (
  instance_name text primary key check (instance_name ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'),
  priority smallint not null unique check (priority between 0 and 2),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null
);

alter table public.whatsapp_sender_instances enable row level security;
revoke all on public.whatsapp_sender_instances from public, anon, authenticated;
grant select on public.whatsapp_sender_instances to authenticated;
grant all on public.whatsapp_sender_instances to service_role;
create policy whatsapp_sender_instances_admin_read on public.whatsapp_sender_instances
  for select to authenticated using ((select private.operator_can('admin')));

create function public.operator_whatsapp_senders()
returns table (instance_name text, priority smallint, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  return query select s.instance_name, s.priority, s.created_at
    from public.whatsapp_sender_instances s where s.priority between 1 and 2 order by s.priority;
end; $$;
revoke all on function public.operator_whatsapp_senders() from public, anon;
grant execute on function public.operator_whatsapp_senders() to authenticated;

create function public.save_operator_whatsapp_sender(p_instance_name text, p_priority smallint)
returns void language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if p_instance_name !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$' or p_priority not in (1, 2) then
    raise exception 'invalid sender' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('credmaispay-whatsapp-senders'));
  select count(*) into v_count from public.whatsapp_sender_instances;
  if not exists (select 1 from public.whatsapp_sender_instances where instance_name = p_instance_name) and v_count >= 2 then
    raise exception 'sender limit reached' using errcode = '22023';
  end if;
  update public.whatsapp_sender_instances set priority = 0 where instance_name = p_instance_name;
  update public.whatsapp_sender_instances set priority = 0 where priority = p_priority;
  insert into public.whatsapp_sender_instances (instance_name, priority, created_by)
    values (p_instance_name, p_priority, (select auth.uid()))
    on conflict (instance_name) do update set priority = excluded.priority;
  update public.whatsapp_sender_instances set priority = 3 - p_priority where priority = 0;
end; $$;
revoke all on function public.save_operator_whatsapp_sender(text, smallint) from public, anon;
grant execute on function public.save_operator_whatsapp_sender(text, smallint) to authenticated;

-- The correlation is recorded only for an accepted reminder on a configured collection sender.
create table private.evolution_collection_links (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null unique references public.notification_jobs(id) on delete cascade,
  instance text not null check (instance ~ '^[A-Za-z0-9_-]{1,63}$'),
  message_sha256 text not null check (message_sha256 ~ '^[0-9a-f]{64}$'),
  recipient_sha256 text not null check (recipient_sha256 ~ '^[0-9a-f]{64}$'),
  sale_id uuid not null references public.sales(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  recorded_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  unique(instance, message_sha256)
);
create index evolution_collection_links_expiry on private.evolution_collection_links(expires_at);
create index evolution_collection_links_sale on private.evolution_collection_links(sale_id);
create index evolution_collection_links_customer on private.evolution_collection_links(customer_id);
alter table private.evolution_collection_links enable row level security;
revoke all on private.evolution_collection_links from public, anon, authenticated, service_role;

create table private.evolution_collection_replies (
  instance text not null,
  message_sha256 text not null check (message_sha256 ~ '^[0-9a-f]{64}$'),
  link_id uuid not null references private.evolution_collection_links(id) on delete cascade,
  primary key(instance, message_sha256)
);
create index evolution_collection_replies_link on private.evolution_collection_replies(link_id);
alter table private.evolution_collection_replies enable row level security;
revoke all on private.evolution_collection_replies from public, anon, authenticated, service_role;

create function private.evolution_br_number(p_phone text)
returns text language sql immutable strict set search_path = '' as $$
  select case when value ~ '^[0-9]{10,11}$' then '55' || value
    when value ~ '^55[0-9]{10,11}$' then value end
  from (select regexp_replace(p_phone, '[^0-9]', '', 'g') as value) digits;
$$;
revoke all on function private.evolution_br_number(text) from public, anon, authenticated, service_role;

create function private.create_bound_customer_request(v_cpf text, p_kind text, p_sale_id uuid, p_message text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid;
  v_name text;
  v_id uuid;
begin
  if v_cpf is null then return 'invalid_session'; end if;
  if p_kind not in ('renegociacao', 'segunda_via', 'atualizar_dados', 'duvida', 'outro', 'mudar_vencimento', 'cancelamento', 'comprovante', 'golpe', 'nao_reconheco')
    or p_message is null or length(trim(p_message)) not between 3 and 2000 or (p_kind = 'nao_reconheco' and p_sale_id is null) then return 'invalid'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  if (select count(*) from public.customer_requests where cpf = v_cpf and created_at > now() - interval '1 day') >= 10 then return 'too_many'; end if;
  if p_sale_id is not null then
    select s.store_id into v_store
    from public.sales s
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where s.id = p_sale_id and c.cpf = v_cpf;
    if v_store is null then return 'invalid'; end if;
  end if;
  select full_name into v_name from public.customers where cpf = v_cpf order by updated_at desc limit 1;
  insert into public.customer_requests (cpf, customer_name, store_id, sale_id, kind, message)
  values (v_cpf, v_name, v_store, p_sale_id, p_kind, trim(p_message)) returning id into v_id;
  insert into public.user_notifications (user_id, store_id, event_type, href, details)
  select m.user_id, coalesce(v_store, (select store_id from public.customers where cpf = v_cpf order by updated_at desc limit 1)),
    case when p_kind = 'nao_reconheco' then 'customer.unrecognized' else 'customer.request' end,
    '/operador/atendimentos', jsonb_build_object('kind', p_kind, 'name', v_name, 'request_id', v_id)
  from public.user_memberships m where m.role = 'operator' and m.active;
  return v_id::text;
end $$;
revoke all on function private.create_bound_customer_request(text,text,uuid,text) from public, anon, authenticated, service_role;

create or replace function public.customer_create_request(p_token text, p_kind text, p_sale_id uuid, p_message text)
returns text language sql security definer set search_path = '' as $$
  select private.create_bound_customer_request(private.customer_session_cpf(p_token), p_kind, p_sale_id, p_message);
$$;

create function public.record_evolution_collection_link(p_job_id uuid, p_instance text, p_message_id text, p_jid text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_customer_id uuid; v_sale_id uuid; v_cpf text; v_number text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_instance is null or p_instance !~ '^[A-Za-z0-9_-]{1,63}$'
    or p_message_id is null or p_message_id !~ '^[A-Za-z0-9._:-]{1,160}$'
    or p_jid is null or p_jid !~ '^55[0-9]{10,11}@s\.whatsapp\.net$' then return false; end if;
  v_number := split_part(p_jid, '@', 1);
  select s.id,c.id,c.cpf into v_sale_id,v_customer_id,v_cpf from public.notification_jobs j
  left join public.installments i on i.id = j.installment_id and i.store_id = j.store_id
  left join public.agreement_installments ai on ai.id = j.agreement_installment_id and ai.store_id = j.store_id
  left join public.agreements ag on ag.id = ai.agreement_id and ag.store_id = j.store_id
  join public.sales s on s.id = coalesce(i.sale_id, ag.sale_id) and s.store_id = j.store_id and s.status = 'active'
  join public.applications a on a.id = s.application_id and a.store_id = s.store_id
  join public.customers c on c.id = a.customer_id and c.store_id = a.store_id
  where j.id = p_job_id and j.channel = 'whatsapp' and j.status = 'sending'
    and private.evolution_br_number(c.phone) = v_number;
  if not found then return false; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  if not exists (select 1 from public.customers c where id = v_customer_id and cpf = v_cpf and private.evolution_br_number(c.phone) = v_number)
    or exists (select 1 from public.customers c where c.cpf <> v_cpf and private.evolution_br_number(c.phone) = v_number) then
    return false;
  end if;

  insert into private.evolution_collection_links(job_id,instance,message_sha256,recipient_sha256,sale_id,customer_id)
  values(p_job_id,p_instance,encode(extensions.digest(p_message_id,'sha256'),'hex'),
    encode(extensions.digest(p_jid,'sha256'),'hex'),v_sale_id,v_customer_id)
  on conflict do nothing;
  return found;
end;
$$;
revoke all on function public.record_evolution_collection_link(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.record_evolution_collection_link(uuid,text,text,text) to service_role;

create function public.process_evolution_collection_reply(
  p_instance text, p_message_id text, p_quoted_id text, p_jid text, p_sent_at timestamptz, p_message text
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_link private.evolution_collection_links;
  v_store uuid; v_application uuid; v_cpf text; v_number text; v_request text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_instance is null or p_instance !~ '^[A-Za-z0-9_-]{1,63}$'
    or p_message_id is null or p_message_id !~ '^[A-Za-z0-9._:-]{1,160}$'
    or p_quoted_id is null or p_quoted_id !~ '^[A-Za-z0-9._:-]{1,160}$' or p_message_id = p_quoted_id
    or p_jid is null or p_jid !~ '^55[0-9]{10,11}@s\.whatsapp\.net$'
    or p_sent_at is null or p_sent_at > now() + interval '5 minutes'
    or length(btrim(coalesce(p_message,''))) not between 3 and 1970 then return 'ignored'; end if;
  select * into v_link from private.evolution_collection_links
  where instance = p_instance and message_sha256 = encode(extensions.digest(p_quoted_id,'sha256'),'hex')
    and recipient_sha256 = encode(extensions.digest(p_jid,'sha256'),'hex')
    and expires_at > now() and p_sent_at >= recorded_at - interval '2 minutes'
  for share;
  if not found then return 'ignored'; end if;

  select s.store_id,a.id,c.cpf into v_store,v_application,v_cpf from public.sales s
  join public.applications a on a.id = s.application_id and a.store_id = s.store_id
  join public.customers c on c.id = a.customer_id and c.store_id = a.store_id
  where s.id = v_link.sale_id and s.status = 'active' and c.id = v_link.customer_id;
  if not found then return 'ignored'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf,0));
  v_number := split_part(p_jid,'@',1);
  if not exists (select 1 from public.customers c where id = v_link.customer_id and cpf = v_cpf and private.evolution_br_number(c.phone) = v_number)
    or exists (select 1 from public.customers c where c.cpf <> v_cpf and private.evolution_br_number(c.phone) = v_number) then
    return 'ignored';
  end if;

  insert into private.evolution_collection_replies(instance,message_sha256,link_id)
  values(p_instance,encode(extensions.digest(p_message_id,'sha256'),'hex'),v_link.id) on conflict do nothing;
  if not found then return 'duplicate'; end if;
  if upper(btrim(p_message)) = 'SAIR' then
    insert into public.contact_optouts(cpf,channel,reason)
    values(v_cpf,'whatsapp','Pedido no WhatsApp em resposta a aviso de cobrança') on conflict (cpf,channel) do nothing;
    insert into public.audit_events(store_id,application_id,event_type,details)
    values(v_store,v_application,'support.customer_whatsapp_opted_out',jsonb_build_object('job_id',v_link.job_id));
    return 'opted_out';
  end if;
  v_request := private.create_bound_customer_request(v_cpf,'duvida',v_link.sale_id,E'Recebido pelo WhatsApp\n\n' || btrim(p_message));
  if v_request in ('invalid','invalid_session','too_many') then return 'ignored'; end if;
  insert into public.audit_events(store_id,application_id,event_type,details)
  values(v_store,v_application,'support.customer_whatsapp_received',jsonb_build_object('job_id',v_link.job_id,'request_id',v_request));
  return 'recorded';
end;
$$;
revoke all on function public.process_evolution_collection_reply(text,text,text,text,timestamptz,text) from public, anon, authenticated;
grant execute on function public.process_evolution_collection_reply(text,text,text,text,timestamptz,text) to service_role;

create function public.purge_expired_evolution_collection_links(p_limit integer default 200)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_limit is null or p_limit not between 1 and 1000 then raise exception 'invalid limit' using errcode = '22023'; end if;
  delete from private.evolution_collection_links where id in (
    select id from private.evolution_collection_links where expires_at <= now()
    order by expires_at,id limit p_limit for update skip locked
  );
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.purge_expired_evolution_collection_links(integer) from public, anon, authenticated;
grant execute on function public.purge_expired_evolution_collection_links(integer) to service_role;

notify pgrst, 'reload schema';

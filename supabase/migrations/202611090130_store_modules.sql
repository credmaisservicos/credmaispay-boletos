-- Operational records only: quotes and customer intentions never approve credit or move money.
create table public.customer_purchase_interests (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  cpf text not null check (cpf ~ '^[0-9]{11}$'),
  request_key uuid not null,
  contact_name text not null check(length(trim(contact_name)) between 2 and 180),
  contact_phone text not null check(contact_phone = '' or contact_phone ~ '^[0-9]{10,11}$'),
  contact_shared_at timestamptz not null default now(),
  description text not null check (length(trim(description)) between 3 and 300),
  amount_cents bigint not null check (amount_cents between 1 and 99999999999),
  entry_cents bigint not null check (entry_cents >= 0 and entry_cents < amount_cents),
  installment_count integer not null check (installment_count between 1 and 48),
  payment_frequency text not null check (payment_frequency in ('monthly','weekly','fortnightly')),
  stage text not null default 'saved' check (stage in ('saved','contacted','quoted','closed','cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(cpf,store_id,request_key),
  unique(id,store_id)
);
create index purchase_interests_store_idx on public.customer_purchase_interests(store_id,created_at desc);
create index purchase_interests_customer_idx on public.customer_purchase_interests(cpf,created_at desc);
create unique index purchase_interests_open_unique on public.customer_purchase_interests(cpf,store_id,description,amount_cents,entry_cents,installment_count,payment_frequency) where stage in ('saved','contacted','quoted');
alter table public.customer_purchase_interests enable row level security;
revoke all on public.customer_purchase_interests from public,anon,authenticated;
create policy purchase_interests_store_read on public.customer_purchase_interests for select to authenticated
  using(store_id=(select private.current_store_id()) and (select private.store_can('vender')));

create table public.store_quotations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  customer_id uuid not null,
  interest_id uuid,
  request_key uuid not null,
  description text not null check(length(trim(description)) between 3 and 300),
  amount_cents bigint not null check(amount_cents between 1 and 99999999999),
  entry_cents bigint not null check(entry_cents >= 0 and entry_cents < amount_cents),
  installment_count integer not null check(installment_count between 1 and 48),
  payment_frequency text not null check(payment_frequency in ('monthly','weekly','fortnightly')),
  valid_until date not null check(isfinite(valid_until)),
  next_contact_on date check(next_contact_on is null or isfinite(next_contact_on)),
  stage text not null default 'open' check(stage in ('open','sent','closed','converted')),
  application_id uuid,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key(customer_id,store_id) references public.customers(id,store_id),
  foreign key(interest_id,store_id) references public.customer_purchase_interests(id,store_id),
  foreign key(application_id,store_id) references public.applications(id,store_id),
  unique(store_id,request_key),
  unique(application_id),
  check((stage='converted')=(application_id is not null))
);
create index store_quotations_store_idx on public.store_quotations(store_id,created_at desc);
create index store_quotations_customer_idx on public.store_quotations(customer_id,store_id);
create index store_quotations_interest_idx on public.store_quotations(interest_id) where interest_id is not null;
alter table public.store_quotations enable row level security;
revoke all on public.store_quotations from public,anon,authenticated;
grant select on public.store_quotations to authenticated;
create policy store_quotations_read on public.store_quotations for select to authenticated
  using(store_id=(select private.current_store_id()) and (select private.store_can('vender')) and ((select private.store_sees_all()) or created_by=(select auth.uid())));

create table public.store_aftersale_events (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null,
  request_key uuid not null,
  kind text not null check(kind in ('delivery_scheduled','delivered','exchange_requested','return_requested','in_review','resolved')),
  scheduled_on date check(scheduled_on is null or isfinite(scheduled_on)),
  notes text not null check(length(trim(notes)) between 3 and 1000),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  foreign key(sale_id,store_id) references public.sales(id,store_id),
  unique(store_id,request_key),
  check(kind <> 'delivery_scheduled' or scheduled_on is not null)
);
create index store_aftersale_sale_idx on public.store_aftersale_events(store_id,sale_id,created_at desc);
alter table public.store_aftersale_events enable row level security;
revoke all on public.store_aftersale_events from public,anon,authenticated;
grant select on public.store_aftersale_events to authenticated;
create policy store_aftersale_read on public.store_aftersale_events for select to authenticated
  using(store_id=(select private.current_store_id()) and (select private.store_can('vender')) and exists(select 1 from public.sales s where s.id=store_aftersale_events.sale_id and s.store_id=store_aftersale_events.store_id));

create function private.store_modules_access()
returns uuid language plpgsql stable security definer set search_path='' as $$
declare v_store uuid:=(select private.current_store_id());
begin
  if v_store is null or not (select private.store_can('vender')) or not exists(select 1 from public.stores where id=v_store and active) then
    raise exception 'store selling access required' using errcode='42501';
  end if;
  return v_store;
end; $$;
revoke all on function private.store_modules_access() from public,anon,authenticated;

create function public.store_save_quotation(p_id uuid,p_request_key uuid,p_customer_id uuid,p_description text,p_amount_cents bigint,p_entry_cents bigint,p_installment_count integer,p_payment_frequency text,p_valid_until date,p_next_contact_on date,p_stage text,p_interest_id uuid default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access(); v_id uuid; v_quote public.store_quotations; v_cpf text; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  if p_stage is null or p_stage not in ('open','sent','closed') or p_request_key is null then raise exception 'invalid quotation' using errcode='22023'; end if;
  if p_stage <> 'closed' and (p_valid_until is null or p_valid_until<v_today or not isfinite(p_valid_until) or (p_next_contact_on is not null and (p_next_contact_on<v_today or not isfinite(p_next_contact_on)))) then raise exception 'invalid quotation date' using errcode='22023'; end if;
  if p_installment_count is null or p_installment_count>private.store_max_installments(v_store) then raise exception 'installment limit exceeded' using errcode='22023'; end if;
  select cpf into v_cpf from public.customers where id=p_customer_id and store_id=v_store and archived_at is null and private.crm_can_customer(id);
  if not found then raise exception 'customer access denied' using errcode='42501'; end if;
  if p_id is not null then
    select * into v_quote from public.store_quotations where id=p_id and store_id=v_store and (private.store_sees_all() or created_by=(select auth.uid())) for update;
    if not found then raise exception 'quotation access denied' using errcode='42501'; end if;
  end if;
  if p_interest_id is not null then
    perform 1 from public.customer_purchase_interests where id=p_interest_id and store_id=v_store and cpf=v_cpf and stage in ('saved','contacted','quoted') for update;
    if not found then raise exception 'interest access denied' using errcode='42501'; end if;
  end if;
  if p_id is not null then
    if v_quote.interest_id is distinct from p_interest_id then raise exception 'quotation interest is immutable' using errcode='22023'; end if;
    if v_quote.stage='converted' then raise exception 'quotation already converted' using errcode='55000'; end if;
    update public.store_quotations set customer_id=p_customer_id,description=trim(p_description),amount_cents=p_amount_cents,entry_cents=p_entry_cents,
      installment_count=p_installment_count,payment_frequency=p_payment_frequency,valid_until=p_valid_until,next_contact_on=p_next_contact_on,stage=p_stage,updated_at=now() where id=p_id;
    v_id:=p_id;
  else
    insert into public.store_quotations(store_id,customer_id,interest_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,valid_until,next_contact_on,stage,created_by)
    values(v_store,p_customer_id,p_interest_id,p_request_key,trim(p_description),p_amount_cents,p_entry_cents,p_installment_count,p_payment_frequency,p_valid_until,p_next_contact_on,p_stage,(select auth.uid()))
    on conflict(store_id,request_key) do nothing returning id into v_id;
    if v_id is null then select id into v_id from public.store_quotations where store_id=v_store and request_key=p_request_key and (private.store_sees_all() or created_by=(select auth.uid())); end if;
    if v_id is null then raise exception 'request key unavailable' using errcode='42501'; end if;
  end if;
  if p_interest_id is not null then update public.customer_purchase_interests set stage='quoted',updated_at=now() where id=p_interest_id; end if;
  return v_id;
end; $$;
revoke all on function public.store_save_quotation(uuid,uuid,uuid,text,bigint,bigint,integer,text,date,date,text,uuid) from public,anon;
grant execute on function public.store_save_quotation(uuid,uuid,uuid,text,bigint,bigint,integer,text,date,date,text,uuid) to authenticated;

create function public.store_convert_quotation(p_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access(); q public.store_quotations; v_id uuid; v_today date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
  select * into q from public.store_quotations where id=p_id and store_id=v_store and (private.store_sees_all() or created_by=(select auth.uid())) for update;
  if not found then raise exception 'quotation access denied' using errcode='42501'; end if;
  if q.application_id is not null then return q.application_id; end if;
  if q.interest_id is not null then
    perform 1 from public.customer_purchase_interests where id=q.interest_id for update;
    if exists(select 1 from public.customer_purchase_interests where id=q.interest_id and stage='cancelled') then raise exception 'customer cancelled interest; reconfirm first' using errcode='55000'; end if;
  end if;
  if q.stage not in ('open','sent') or q.valid_until<v_today then raise exception 'quotation closed or expired' using errcode='55000'; end if;
  perform 1 from public.customers where id=q.customer_id and store_id=v_store and archived_at is null and private.crm_can_customer(id) for key share;
  if not found then raise exception 'restore customer first' using errcode='55000'; end if;
  -- Principal only: the native form recomputes the current rate before any submission.
  insert into public.applications(store_id,customer_id,request_key,status,proposed_sale_amount_cents,proposed_entry_cents,proposed_installment_count,proposed_installment_cents,proposed_payment_frequency,proposed_first_due_on,sale_description,store_notes,created_by,consent_at,customer_waiting)
  values(v_store,q.customer_id,gen_random_uuid(),'draft',q.amount_cents,q.entry_cents,q.installment_count,
    (q.amount_cents-q.entry_cents+q.installment_count-1)/q.installment_count,q.payment_frequency,
    v_today+case q.payment_frequency when 'weekly' then 7 when 'fortnightly' then 15 else 30 end,q.description,
    'Origem: orçamento. Rever cadastro, taxas atuais e condições antes de enviar.',(select auth.uid()),null,false) returning id into v_id;
  update public.store_quotations set application_id=v_id,stage='converted',updated_at=now() where id=q.id;
  insert into public.audit_events(store_id,actor_id,application_id,event_type,details) values(v_store,(select auth.uid()),v_id,'quotation.converted',jsonb_build_object('quotation_id',q.id));
  return v_id;
end; $$;
revoke all on function public.store_convert_quotation(uuid) from public,anon;
grant execute on function public.store_convert_quotation(uuid) to authenticated;

create function public.store_close_quotation(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access();
begin
  update public.store_quotations set stage='closed',updated_at=now() where id=p_id and store_id=v_store and stage in ('open','sent','closed') and (private.store_sees_all() or created_by=(select auth.uid()));
  if not found then raise exception 'quotation access denied' using errcode='42501'; end if;
end; $$;
revoke all on function public.store_close_quotation(uuid) from public,anon;
grant execute on function public.store_close_quotation(uuid) to authenticated;

create function public.store_add_aftersale_event(p_sale_id uuid,p_request_key uuid,p_kind text,p_scheduled_on date,p_notes text)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access(); v_id uuid;
begin
  perform 1 from public.sales where id=p_sale_id and store_id=v_store and private.crm_can_application(application_id) for key share;
  if not found then raise exception 'sale access denied' using errcode='42501'; end if;
  if p_scheduled_on is not null and (not isfinite(p_scheduled_on) or p_scheduled_on<(now() at time zone 'America/Sao_Paulo')::date) then raise exception 'invalid scheduled date' using errcode='22023'; end if;
  insert into public.store_aftersale_events(store_id,sale_id,request_key,kind,scheduled_on,notes,created_by)
    values(v_store,p_sale_id,p_request_key,p_kind,p_scheduled_on,trim(p_notes),(select auth.uid())) on conflict(store_id,request_key) do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.store_aftersale_events where store_id=v_store and request_key=p_request_key and sale_id=p_sale_id; end if;
  if v_id is null then raise exception 'request key already used' using errcode='22023'; end if;
  return v_id;
end; $$;
revoke all on function public.store_add_aftersale_event(uuid,uuid,text,date,text) from public,anon;
grant execute on function public.store_add_aftersale_event(uuid,uuid,text,date,text) to authenticated;

create function public.customer_interest_stores(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(x order by x.name) from (select id,name,city,state,private.store_max_installments(id) as max_installments from public.stores where active and slug not like 'loja-teste-qa-%') x),'[]'::jsonb);
end; $$;
revoke all on function public.customer_interest_stores(text) from public;
grant execute on function public.customer_interest_stores(text) to anon,authenticated;

create function public.customer_save_interest(p_token text,p_store_id uuid,p_request_key uuid,p_description text,p_amount_cents bigint,p_entry_cents bigint,p_installment_count integer,p_payment_frequency text,p_contact_name text,p_contact_phone text,p_contact_consent boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token); v_id uuid;
begin
  if v_cpf is null then raise exception 'customer session required' using errcode='42501'; end if;
  if p_contact_consent is distinct from true or length(trim(coalesce(p_contact_name,''))) not between 2 and 180 or coalesce(p_contact_phone,'') !~ '^[0-9]{10,11}$' then raise exception 'contact and sharing consent required' using errcode='22023'; end if;
  perform 1 from public.stores where id=p_store_id and active and slug not like 'loja-teste-qa-%' for key share;
  if not found then raise exception 'active partner store required' using errcode='22023'; end if;
  if p_installment_count is null or p_installment_count>private.store_max_installments(p_store_id) then raise exception 'installment limit exceeded' using errcode='22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended(v_cpf||':purchase-interest',0));
  select id into v_id from public.customer_purchase_interests where cpf=v_cpf and store_id=p_store_id and request_key=p_request_key;
  if v_id is not null then return v_id; end if;
  select id into v_id from public.customer_purchase_interests where cpf=v_cpf and store_id=p_store_id and description=trim(p_description) and amount_cents=p_amount_cents and entry_cents=p_entry_cents and installment_count=p_installment_count and payment_frequency=p_payment_frequency and stage in ('saved','contacted','quoted');
  if v_id is not null then return v_id; end if;
  if (select count(*) from public.customer_purchase_interests where cpf=v_cpf and created_at>=now()-interval '24 hours')>=20 then raise exception 'daily interest limit reached' using errcode='22023'; end if;
  insert into public.customer_purchase_interests(cpf,store_id,request_key,description,amount_cents,entry_cents,installment_count,payment_frequency,contact_name,contact_phone)
    values(v_cpf,p_store_id,p_request_key,trim(p_description),p_amount_cents,p_entry_cents,p_installment_count,p_payment_frequency,trim(p_contact_name),p_contact_phone)
    on conflict do nothing returning id into v_id;
  if v_id is null then select id into v_id from public.customer_purchase_interests where cpf=v_cpf and store_id=p_store_id and description=trim(p_description) and amount_cents=p_amount_cents and entry_cents=p_entry_cents and installment_count=p_installment_count and payment_frequency=p_payment_frequency and stage in ('saved','contacted','quoted'); end if;
  return v_id;
end; $$;
revoke all on function public.customer_save_interest(text,uuid,uuid,text,bigint,bigint,integer,text,text,text,boolean) from public;
grant execute on function public.customer_save_interest(text,uuid,uuid,text,bigint,bigint,integer,text,text,text,boolean) to anon,authenticated;

create function public.customer_interests_list(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (select i.id,i.store_id,s.name as store_name,i.description,i.amount_cents,i.entry_cents,i.installment_count,i.payment_frequency,i.stage,i.created_at from public.customer_purchase_interests i join public.stores s on s.id=i.store_id where i.cpf=v_cpf order by i.created_at desc limit 200) x),'[]'::jsonb);
end; $$;
revoke all on function public.customer_interests_list(text) from public;
grant execute on function public.customer_interests_list(text) to anon,authenticated;

create function public.customer_cancel_interest(p_token text,p_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return false; end if;
  update public.customer_purchase_interests set stage='cancelled',updated_at=now() where id=p_id and cpf=v_cpf and stage in ('saved','contacted','quoted');
  return found;
end; $$;
revoke all on function public.customer_cancel_interest(text,uuid) from public;
grant execute on function public.customer_cancel_interest(text,uuid) to anon,authenticated;

create function public.store_interests_list()
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access();
begin
  return coalesce((select jsonb_agg(x order by x.created_at desc) from (
    select i.id,i.store_id,i.contact_name,i.contact_phone,i.contact_shared_at,i.description,i.amount_cents,i.entry_cents,i.installment_count,i.payment_frequency,i.stage,i.created_at,
      c.id as customer_id,coalesce(c.full_name,'Cliente ainda sem cadastro nesta loja') as customer_name
    from public.customer_purchase_interests i left join public.customers c on c.store_id=v_store and c.cpf=i.cpf and c.archived_at is null where i.store_id=v_store and (private.store_sees_all() or (c.id is not null and private.crm_can_customer(c.id))) order by i.created_at desc limit 200
  ) x),'[]'::jsonb);
end; $$;
revoke all on function public.store_interests_list() from public,anon;
grant execute on function public.store_interests_list() to authenticated;

create function public.store_update_interest(p_id uuid,p_stage text)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_store uuid:=private.store_modules_access();
begin
  if p_stage is null or p_stage not in ('contacted','closed') then raise exception 'invalid interest stage' using errcode='22023'; end if;
  update public.customer_purchase_interests set stage=p_stage,updated_at=now() where id=p_id and store_id=v_store and stage in ('saved','contacted','quoted') and (private.store_sees_all() or exists(select 1 from public.customers c where c.store_id=v_store and c.cpf=customer_purchase_interests.cpf and private.crm_can_customer(c.id)));
  return found;
end; $$;
revoke all on function public.store_update_interest(uuid,text) from public,anon;
grant execute on function public.store_update_interest(uuid,text) to authenticated;

-- Follow the authorized native anonymization; operational and financial history stays in place.
create function private.anonymize_store_module_contacts()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.full_name='Titular anonimizado' and old.full_name is distinct from new.full_name and new.phone='' and new.email='' then
    update public.customer_purchase_interests set contact_name='Titular anonimizado',contact_phone='',description='[anonimizado]',
      stage=case when stage='cancelled' then stage else 'closed' end,updated_at=now() where cpf=new.cpf;
    update public.store_quotations set description='[anonimizado]',updated_at=now() where customer_id in(select id from public.customers where cpf=new.cpf);
    update public.store_aftersale_events set notes='[anonimizado]' where sale_id in(select s.id from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=new.cpf);
  end if;
  return new;
end; $$;
revoke all on function private.anonymize_store_module_contacts() from public,anon,authenticated;
create trigger customers_anonymize_store_modules after update of full_name on public.customers for each row execute function private.anonymize_store_module_contacts();

-- Preserve the existing export guard and history fields; derive every added relation from its token.
create or replace function public.customer_self_export(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_original jsonb; v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  v_original:=private.customer_self_export(p_token);
  return v_original||jsonb_build_object(
    'request_history',coalesce((select jsonb_agg(to_jsonb(t)) from(select e.id,e.request_id,e.actor_kind,e.event_type,e.body,e.created_at from public.customer_request_events e join public.customer_requests r on r.id=e.request_id where r.cpf=v_cpf order by e.created_at)t),'[]'::jsonb),
    'attachment_versions',coalesce((select jsonb_agg(to_jsonb(t)) from(select id,request_id,mime_type,file_size_bytes,created_at,superseded_by from public.customer_request_attachments where cpf=v_cpf)t),'[]'::jsonb),
    'activity_preferences',coalesce((select jsonb_agg(to_jsonb(t)-'cpf') from public.customer_activity_preferences t where cpf=v_cpf),'[]'::jsonb),
    'purchase_interests',coalesce((select jsonb_agg(to_jsonb(t)-'cpf') from public.customer_purchase_interests t where cpf=v_cpf),'[]'::jsonb),
    'quotations',coalesce((select jsonb_agg(to_jsonb(t)) from(select q.id,q.store_id,q.description,q.amount_cents,q.entry_cents,q.installment_count,q.payment_frequency,q.valid_until,q.stage,q.created_at from public.store_quotations q join public.customers c on c.id=q.customer_id where c.cpf=v_cpf)t),'[]'::jsonb),
    'aftersale_events',coalesce((select jsonb_agg(to_jsonb(t)) from(select e.id,e.sale_id,e.kind,e.scheduled_on,e.notes,e.created_at from public.store_aftersale_events e join public.sales s on s.id=e.sale_id join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=v_cpf)t),'[]'::jsonb)
  );
end; $$;
revoke all on function public.customer_self_export(text) from public;
grant execute on function public.customer_self_export(text) to anon,authenticated;

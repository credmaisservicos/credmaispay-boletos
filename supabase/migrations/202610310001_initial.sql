create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.stores (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9-]+$'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.user_memberships (
  user_id uuid primary key references auth.users(id) on delete cascade,
  store_id uuid references public.stores(id),
  role text not null check (role in ('operator', 'store_admin', 'store_staff')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint membership_role_store_pair check (
    (role = 'operator' and store_id is null)
    or (role in ('store_admin', 'store_staff') and store_id is not null)
  )
);

create table public.customers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  full_name text not null check (length(trim(full_name)) between 2 and 180),
  cpf text not null check (cpf ~ '^[0-9]{11}$'),
  birth_date date,
  phone text not null,
  email text not null,
  postal_code text,
  address_line text,
  address_number text,
  address_complement text,
  neighborhood text,
  city text,
  state text check (state is null or state ~ '^[A-Z]{2}$'),
  occupation text,
  monthly_income_cents bigint check (monthly_income_cents is null or monthly_income_cents >= 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customers_store_cpf_unique unique (store_id, cpf),
  constraint customers_id_store_unique unique (id, store_id)
);

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  request_key uuid not null,
  protocol text not null unique default ('CP-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  store_id uuid not null references public.stores(id),
  customer_id uuid not null,
  status text not null default 'draft' check (status in (
    'draft', 'submitted', 'in_review', 'needs_information', 'approved', 'rejected', 'sale_completed', 'cancelled'
  )),
  proposed_sale_amount_cents bigint not null check (proposed_sale_amount_cents between 1 and 99999999999),
  proposed_entry_cents bigint not null default 0 check (proposed_entry_cents between 0 and 99999999999),
  proposed_installment_count integer not null check (proposed_installment_count between 1 and 48),
  proposed_installment_cents bigint not null check (proposed_installment_cents between 1 and 99999999999),
  proposed_first_due_on date not null,
  sale_description text,
  store_notes text,
  customer_waiting boolean not null default true,
  created_by uuid not null references auth.users(id),
  submitted_at timestamptz,
  consent_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint applications_customer_same_store foreign key (customer_id, store_id) references public.customers(id, store_id),
  constraint applications_store_request_unique unique (store_id, request_key),
  constraint applications_entry_below_sale check (proposed_entry_cents < proposed_sale_amount_cents),
  constraint applications_proposed_total_covers_sale check (proposed_entry_cents + proposed_installment_count::bigint * proposed_installment_cents >= proposed_sale_amount_cents),
  constraint applications_id_store_unique unique (id, store_id)
);

create index applications_queue_idx on public.applications (status, created_at);
create index applications_store_queue_idx on public.applications (store_id, status, created_at);

create table public.application_documents (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  application_id uuid not null,
  document_type text not null check (document_type in ('identity', 'address', 'bank_statement', 'payslip', 'other_income')),
  file_name text not null,
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 20971520),
  object_path text not null unique,
  statement_month date,
  active boolean not null default true,
  uploaded_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint bank_statement_requires_period check (document_type <> 'bank_statement' or statement_month is not null),
  constraint document_path_matches_parent check (object_path like store_id::text || '/' || application_id::text || '/%'),
  constraint documents_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id)
);

create index application_documents_lookup_idx on public.application_documents (application_id, document_type);
create unique index bank_statement_month_unique on public.application_documents (application_id, statement_month)
  where document_type = 'bank_statement' and active;

create table public.application_decisions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  application_id uuid not null,
  operator_id uuid not null references auth.users(id),
  action text not null check (action in ('approved', 'rejected', 'needs_information')),
  reason text,
  approved_sale_amount_cents bigint check (approved_sale_amount_cents is null or approved_sale_amount_cents between 1 and 99999999999),
  approved_entry_cents bigint check (approved_entry_cents is null or approved_entry_cents between 0 and 99999999999),
  approved_installment_count integer check (approved_installment_count is null or approved_installment_count between 1 and 48),
  approved_installment_cents bigint check (approved_installment_cents is null or approved_installment_cents between 1 and 9999999999999),
  approved_addon_rate_bps integer check (approved_addon_rate_bps is null or approved_addon_rate_bps between 0 and 10000),
  approved_total_installments_cents bigint check (approved_total_installments_cents is null or approved_total_installments_cents between 1 and 9999999999999),
  valid_until date,
  created_at timestamptz not null default now(),
  constraint decisions_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id),
  constraint approval_has_terms check (
    action <> 'approved' or (
      approved_sale_amount_cents is not null and approved_entry_cents is not null
      and approved_installment_count is not null and approved_installment_cents is not null
      and approved_addon_rate_bps is not null and approved_total_installments_cents is not null
      and valid_until is not null
      and approved_entry_cents < approved_sale_amount_cents
      and approved_total_installments_cents = (approved_sale_amount_cents - approved_entry_cents)
        + round((approved_sale_amount_cents - approved_entry_cents)::numeric * approved_addon_rate_bps / 10000)::bigint
      and approved_installment_cents = ceil(approved_total_installments_cents::numeric / approved_installment_count)::bigint
    )
  )
);

create index application_decisions_latest_idx on public.application_decisions (application_id, created_at desc);

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  application_id uuid not null unique,
  status text not null default 'active' check (status in ('active', 'cancelled', 'paid')),
  sale_amount_cents bigint not null check (sale_amount_cents > 0),
  entry_cents bigint not null check (entry_cents >= 0),
  installment_count integer not null check (installment_count between 1 and 48),
  installment_cents bigint not null check (installment_cents > 0),
  addon_rate_bps integer not null default 0 check (addon_rate_bps between 0 and 10000),
  total_installments_cents bigint not null check (total_installments_cents > 0),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint sales_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id),
  constraint sales_id_store_unique unique (id, store_id)
);

create table public.installments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  sale_id uuid not null,
  installment_number integer not null check (installment_number between 1 and 48),
  due_on date not null,
  amount_cents bigint not null check (amount_cents > 0),
  status text not null default 'scheduled' check (status in ('scheduled', 'issued', 'sent', 'paid', 'overdue', 'failed', 'cancelled')),
  provider_charge_id text,
  boleto_url text,
  digitable_line text,
  issued_at timestamptz,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  constraint installments_sale_same_store foreign key (sale_id, store_id) references public.sales(id, store_id),
  constraint installments_id_store_unique unique (id, store_id),
  constraint installment_number_unique unique (sale_id, installment_number)
);

create index installments_store_due_idx on public.installments (store_id, due_on, status);

create table public.notification_jobs (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  installment_id uuid not null,
  channel text not null check (channel in ('email', 'whatsapp')),
  scheduled_on date not null,
  status text not null default 'scheduled' check (status in ('scheduled', 'sending', 'sent', 'failed', 'cancelled')),
  attempts smallint not null default 0 check (attempts >= 0),
  last_error_code text,
  provider_message_id text,
  sent_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint notification_jobs_installment_same_store foreign key (installment_id, store_id) references public.installments(id, store_id),
  constraint notification_channel_once unique (installment_id, channel)
);

create index notification_jobs_due_idx on public.notification_jobs (status, scheduled_on);

create table public.provider_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_id text not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  outcome text,
  constraint provider_event_unique unique (provider, event_id)
);

create table public.audit_events (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id),
  application_id uuid,
  actor_id uuid references auth.users(id),
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint audit_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id)
);

create index audit_events_application_idx on public.audit_events (application_id, created_at desc);

create table public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  store_id uuid not null references public.stores(id),
  application_id uuid not null,
  event_type text not null check (event_type in (
    'application.submitted', 'application.approved', 'application.rejected', 'application.needs_information'
  )),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  constraint user_notifications_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id)
);

create index user_notifications_inbox_idx on public.user_notifications (user_id, created_at desc);
create index user_notifications_unread_idx on public.user_notifications (user_id, read_at) where read_at is null;

create table public.platform_settings (
  singleton boolean primary key default true check (singleton),
  default_addon_rate_bps integer not null default 0 check (default_addon_rate_bps between 0 and 10000),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
insert into public.platform_settings (singleton, default_addon_rate_bps) values (true, 0);

create function private.current_store_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.store_id
  from public.user_memberships as m
  where m.user_id = (select auth.uid())
    and m.active
    and m.role in ('store_admin', 'store_staff')
    and exists (select 1 from public.stores s where s.id = m.store_id and s.active)
  limit 1
$$;

create function private.is_operator()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_memberships as m
    where m.user_id = (select auth.uid()) and m.active and m.role = 'operator'
  )
$$;

create function private.is_store_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_memberships as m
    where m.user_id = (select auth.uid()) and m.active and m.role = 'store_admin'
  )
$$;

revoke all on function private.current_store_id() from public;
revoke all on function private.is_operator() from public;
revoke all on function private.is_store_admin() from public;
grant execute on function private.current_store_id() to authenticated;
grant execute on function private.is_operator() to authenticated;
grant execute on function private.is_store_admin() to authenticated;

alter table public.stores enable row level security;
alter table public.user_memberships enable row level security;
alter table public.customers enable row level security;
alter table public.applications enable row level security;
alter table public.application_documents enable row level security;
alter table public.application_decisions enable row level security;
alter table public.sales enable row level security;
alter table public.installments enable row level security;
alter table public.notification_jobs enable row level security;
alter table public.provider_webhook_events enable row level security;
alter table public.audit_events enable row level security;
alter table public.user_notifications enable row level security;
alter table public.platform_settings enable row level security;

revoke all on table public.stores, public.user_memberships, public.customers, public.applications,
  public.application_documents, public.application_decisions, public.sales, public.installments,
  public.notification_jobs, public.provider_webhook_events, public.audit_events, public.user_notifications, public.platform_settings from anon, authenticated;

grant select on public.stores to authenticated;
grant select on public.user_memberships to authenticated;
grant select, insert on public.customers to authenticated;
grant update (full_name, birth_date, phone, email, postal_code, address_line, address_number,
  address_complement, neighborhood, city, state, occupation, monthly_income_cents, updated_at)
  on public.customers to authenticated;
grant select, insert on public.applications to authenticated;
grant update (customer_id, proposed_sale_amount_cents, proposed_entry_cents, proposed_installment_count,
  proposed_installment_cents, proposed_first_due_on, sale_description, store_notes, customer_waiting, consent_at, updated_at)
  on public.applications to authenticated;
grant select on public.application_documents to authenticated;
grant select on public.application_decisions, public.sales, public.installments,
  public.notification_jobs, public.audit_events to authenticated;
grant select on public.user_notifications to authenticated;
grant update (read_at) on public.user_notifications to authenticated;
grant select on public.platform_settings to authenticated;

create policy stores_read on public.stores for select to authenticated
  using (private.is_operator() or id = (select private.current_store_id()));

create policy memberships_read on public.user_memberships for select to authenticated
  using (
    private.is_operator()
    or user_id = (select auth.uid())
    or (store_id = (select private.current_store_id()) and (select private.is_store_admin()))
  );

create policy customers_read on public.customers for select to authenticated
  using (private.is_operator() or store_id = (select private.current_store_id()));
create policy customers_insert on public.customers for insert to authenticated
  with check (store_id = (select private.current_store_id()) and created_by = (select auth.uid()));
create policy customers_update on public.customers for update to authenticated
  using (store_id = (select private.current_store_id()))
  with check (store_id = (select private.current_store_id()));

create policy applications_read on public.applications for select to authenticated
  using (private.is_operator() or store_id = (select private.current_store_id()));
create policy applications_insert on public.applications for insert to authenticated
  with check (
    store_id = (select private.current_store_id())
    and created_by = (select auth.uid())
    and status = 'draft'
  );
create policy applications_update on public.applications for update to authenticated
  using (store_id = (select private.current_store_id()) and status in ('draft', 'needs_information'))
  with check (store_id = (select private.current_store_id()) and status in ('draft', 'needs_information'));

create policy application_documents_read on public.application_documents for select to authenticated
  using (private.is_operator() or store_id = (select private.current_store_id()));
create policy application_decisions_read on public.application_decisions for select to authenticated
  using (private.is_operator() or store_id = (select private.current_store_id()));
create policy sales_read on public.sales for select to authenticated
  using (private.is_operator() or store_id = (select private.current_store_id()));
create policy installments_read on public.installments for select to authenticated
  using (private.is_operator() or store_id = (select private.current_store_id()));
create policy notification_jobs_read on public.notification_jobs for select to authenticated
  using (private.is_operator() or store_id = (select private.current_store_id()));
create policy audit_events_read on public.audit_events for select to authenticated
  using (private.is_operator() or store_id = (select private.current_store_id()));
create policy user_notifications_read on public.user_notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy user_notifications_mark_read on public.user_notifications for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy platform_settings_operator_read on public.platform_settings for select to authenticated
  using (private.is_operator());

create function public.submit_application(p_application_id uuid, p_documents jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications;
  v_document record;
  v_prefix text;
begin
  if (select private.current_store_id()) is null then
    raise exception 'store access required' using errcode = '42501';
  end if;

  select * into v_application from public.applications
  where id = p_application_id and store_id = (select private.current_store_id())
  for update;

  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status = 'submitted' then
    return;
  end if;
  if v_application.status not in ('draft', 'needs_information') then
    raise exception 'application cannot be submitted from current status' using errcode = '22023';
  end if;

  if jsonb_typeof(p_documents) <> 'array' or jsonb_array_length(p_documents) not between 6 and 7 then
    raise exception 'invalid document list' using errcode = '22023';
  end if;

  v_prefix := v_application.store_id::text || '/' || v_application.id::text || '/';
  if v_application.status = 'needs_information' then
    update public.application_documents set active = false
    where application_id = v_application.id and active;
  end if;
  for v_document in
    select * from jsonb_to_recordset(p_documents) as d(
      document_type text, file_name text, mime_type text, file_size_bytes bigint,
      object_path text, statement_month date
    )
  loop
    if v_document.object_path is null or left(v_document.object_path, length(v_prefix)) <> v_prefix then
      raise exception 'document path is outside the application' using errcode = '42501';
    end if;
    if not exists (
      select 1 from storage.objects as o
      where o.bucket_id = 'application-documents' and o.name = v_document.object_path
    ) then
      raise exception 'uploaded document was not found' using errcode = '23503';
    end if;
    update public.application_documents
    set active = false
    where application_id = v_application.id
      and active
      and document_type = v_document.document_type
      and (v_document.document_type <> 'bank_statement' or statement_month is not distinct from v_document.statement_month);
    insert into public.application_documents (
      store_id, application_id, document_type, file_name, mime_type,
      file_size_bytes, object_path, statement_month, uploaded_by, active
    ) values (
      v_application.store_id, v_application.id, v_document.document_type,
      left(regexp_replace(v_document.file_name, '[^[:alnum:] ._()-]', '', 'g'), 120),
      v_document.mime_type, v_document.file_size_bytes, v_document.object_path,
      v_document.statement_month, (select auth.uid()), true
    );
  end loop;

  if (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type = 'identity' and d.active) <> 1
    or (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type = 'address' and d.active) <> 1
    or (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type = 'bank_statement' and d.active) <> 3
    or (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type in ('payslip', 'other_income') and d.active) < 1 then
    raise exception 'required documents are missing' using errcode = '23514';
  end if;

  update public.applications set status = 'submitted', submitted_at = now(), updated_at = now()
  where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.submitted',
    jsonb_build_object('document_count', jsonb_array_length(p_documents)));
  insert into public.user_notifications (user_id, store_id, application_id, event_type)
  select m.user_id, v_application.store_id, p_application_id, 'application.submitted'
  from public.user_memberships as m
  where m.role = 'operator' and m.active;
end;
$$;

create function public.start_application_review(p_application_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications;
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select * into v_application from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status <> 'submitted' then
    raise exception 'application is not waiting for review' using errcode = '22023';
  end if;
  update public.applications set status = 'in_review', updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.review_started');
end;
$$;

create function public.review_application(
  p_application_id uuid,
  p_action text,
  p_reason text default null,
  p_approved_sale_amount_cents bigint default null,
  p_approved_entry_cents bigint default null,
  p_approved_installment_count integer default null,
  p_approved_addon_rate_bps integer default 0,
  p_valid_until date default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications;
  v_status text;
  v_total_installments_cents bigint;
  v_installment_cents bigint;
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_action not in ('approved', 'rejected', 'needs_information') then
    raise exception 'invalid decision' using errcode = '22023';
  end if;
  if p_action in ('rejected', 'needs_information') and length(trim(coalesce(p_reason, ''))) not between 3 and 500 then
    raise exception 'a reason is required' using errcode = '22023';
  end if;
  if p_action = 'approved' and (
    coalesce(p_approved_sale_amount_cents, 0) <= 0
    or coalesce(p_approved_entry_cents, -1) < 0
    or coalesce(p_approved_entry_cents, 0) >= coalesce(p_approved_sale_amount_cents, 0)
    or coalesce(p_approved_installment_count, 0) not between 1 and 48
    or coalesce(p_approved_addon_rate_bps, -1) not between 0 and 10000
    or p_valid_until is null or p_valid_until < current_date
  ) then
    raise exception 'approved terms are incomplete or invalid' using errcode = '22023';
  end if;

  select * into v_application from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status not in ('submitted', 'in_review') then
    raise exception 'application cannot be reviewed from current status' using errcode = '22023';
  end if;
  if p_action = 'approved' and p_approved_sale_amount_cents > v_application.proposed_sale_amount_cents then
    raise exception 'approved sale amount cannot exceed the proposal' using errcode = '22023';
  end if;
  if p_action = 'approved' then
    v_total_installments_cents := (p_approved_sale_amount_cents - p_approved_entry_cents)
      + round((p_approved_sale_amount_cents - p_approved_entry_cents)::numeric * p_approved_addon_rate_bps / 10000)::bigint;
    v_installment_cents := ceil(v_total_installments_cents::numeric / p_approved_installment_count)::bigint;
  end if;

  v_status := case p_action
    when 'approved' then 'approved'
    when 'rejected' then 'rejected'
    else 'needs_information'
  end;
  insert into public.application_decisions (
    store_id, application_id, operator_id, action, reason, approved_sale_amount_cents,
    approved_entry_cents, approved_installment_count, approved_installment_cents,
    approved_addon_rate_bps, approved_total_installments_cents, valid_until
  ) values (
    v_application.store_id, p_application_id, (select auth.uid()), p_action, nullif(trim(p_reason), ''),
    p_approved_sale_amount_cents, p_approved_entry_cents, p_approved_installment_count,
    v_installment_cents, p_approved_addon_rate_bps, v_total_installments_cents, p_valid_until
  );
  update public.applications set status = v_status, updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.' || p_action,
    jsonb_build_object('valid_until', p_valid_until, 'addon_rate_bps', p_approved_addon_rate_bps,
      'total_installments_cents', v_total_installments_cents));
  insert into public.user_notifications (user_id, store_id, application_id, event_type)
  select m.user_id, v_application.store_id, p_application_id, 'application.' || p_action
  from public.user_memberships as m
  where m.store_id = v_application.store_id and m.role in ('store_admin', 'store_staff') and m.active;
end;
$$;

create function public.complete_sale(p_application_id uuid, p_first_due_on date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications;
  v_decision public.application_decisions;
  v_sale_id uuid;
  v_regular_installment_cents bigint;
  v_cent_remainder bigint;
begin
  if (select private.current_store_id()) is null then
    raise exception 'store access required' using errcode = '42501';
  end if;
  select * into v_application from public.applications
  where id = p_application_id and store_id = (select private.current_store_id())
  for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if v_application.status <> 'approved' then
    raise exception 'application is not approved' using errcode = '22023';
  end if;

  select * into v_decision from public.application_decisions
  where application_id = p_application_id and action = 'approved'
  order by created_at desc limit 1;
  if not found or v_decision.valid_until < current_date then
    raise exception 'approval is missing or expired' using errcode = '22023';
  end if;
  if p_first_due_on < current_date then
    raise exception 'first due date cannot be in the past' using errcode = '22023';
  end if;

  v_regular_installment_cents := v_decision.approved_total_installments_cents / v_decision.approved_installment_count;
  v_cent_remainder := mod(v_decision.approved_total_installments_cents, v_decision.approved_installment_count);

  insert into public.sales (store_id, application_id, sale_amount_cents, entry_cents, installment_count,
    installment_cents, addon_rate_bps, total_installments_cents, created_by)
  values (v_application.store_id, p_application_id, v_decision.approved_sale_amount_cents,
    v_decision.approved_entry_cents, v_decision.approved_installment_count,
    v_decision.approved_installment_cents, v_decision.approved_addon_rate_bps,
    v_decision.approved_total_installments_cents, (select auth.uid()))
  returning id into v_sale_id;

  insert into public.installments (store_id, sale_id, installment_number, due_on, amount_cents)
  select v_application.store_id, v_sale_id, n,
    (date_trunc('month', p_first_due_on)::date
      + make_interval(months => n - 1)
      + (least(
        extract(day from p_first_due_on)::integer,
        extract(day from (date_trunc('month', p_first_due_on)::date + make_interval(months => n) - interval '1 day'))::integer
      ) - 1)
    )::date,
    v_regular_installment_cents + case when n <= v_cent_remainder then 1 else 0 end
  from generate_series(1, v_decision.approved_installment_count) as series(n);

  insert into public.notification_jobs (store_id, installment_id, channel, scheduled_on)
  select i.store_id, i.id, channel, i.due_on
  from public.installments i
  cross join (values ('email'), ('whatsapp')) as channels(channel)
  where i.sale_id = v_sale_id;

  update public.applications set status = 'sale_completed', updated_at = now() where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'sale.completed');
  return v_sale_id;
end;
$$;

create function public.audit_document_access(p_document_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_document public.application_documents;
begin
  select * into v_document
  from public.application_documents
  where id = p_document_id;
  if not found then raise exception 'document not found' using errcode = 'P0002'; end if;
  if not (select private.is_operator())
    and v_document.store_id is distinct from (select private.current_store_id()) then
    raise exception 'document access denied' using errcode = '42501';
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (
    v_document.store_id, v_document.application_id, (select auth.uid()),
    'document.accessed', jsonb_build_object('document_id', v_document.id, 'document_type', v_document.document_type)
  );
end;
$$;

create function public.claim_due_notification_jobs(p_channels text[], p_limit integer default 25)
returns table (
  job_id uuid, channel text, customer_email text, customer_phone text, customer_name text,
  due_on date, amount_cents bigint, boleto_url text, digitable_line text, protocol text
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_channels is null or cardinality(p_channels) = 0
    or exists (select 1 from unnest(p_channels) as channels(value) where value not in ('email', 'whatsapp')) then
    raise exception 'invalid notification channels' using errcode = '22023';
  end if;

  update public.notification_jobs
  set status = 'failed', last_error_code = 'delivery_result_unknown', updated_at = now()
  where status = 'sending' and updated_at < now() - interval '15 minutes';

  return query
  with candidates as (
    select j.id
    from public.notification_jobs as j
    join public.installments as i on i.id = j.installment_id and i.store_id = j.store_id
    where j.status = 'scheduled'
      and j.scheduled_on <= current_date
      and j.channel = any(p_channels)
      and i.status in ('issued', 'sent', 'overdue')
      and i.boleto_url is not null
    order by j.scheduled_on, j.created_at
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
    for update of j skip locked
  ), claimed as (
    update public.notification_jobs as j
    set status = 'sending', attempts = j.attempts + 1, updated_at = now()
    from candidates as c
    where j.id = c.id
    returning j.id, j.channel, j.installment_id, j.store_id
  )
  select c.id, c.channel, cu.email, cu.phone, cu.full_name,
    i.due_on, i.amount_cents, i.boleto_url, i.digitable_line, a.protocol
  from claimed as c
  join public.installments as i on i.id = c.installment_id and i.store_id = c.store_id
  join public.sales as s on s.id = i.sale_id and s.store_id = i.store_id
  join public.applications as a on a.id = s.application_id and a.store_id = s.store_id
  join public.customers as cu on cu.id = a.customer_id and cu.store_id = a.store_id;
end;
$$;

create function public.finish_notification_job(
  p_job_id uuid,
  p_success boolean,
  p_provider_message_id text default null,
  p_error_code text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) <> 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  update public.notification_jobs
  set status = case when p_success then 'sent' else 'failed' end,
      provider_message_id = case when p_success then left(p_provider_message_id, 240) else null end,
      last_error_code = case when p_success then null else left(coalesce(p_error_code, 'provider_error'), 100) end,
      sent_at = case when p_success then now() else null end,
      updated_at = now()
  where id = p_job_id and status = 'sending';
  if not found then raise exception 'notification job is not being processed' using errcode = '22023'; end if;
end;
$$;

create function public.retry_notification_job(p_job_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.notification_jobs;
  v_application_id uuid;
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select * into v_job from public.notification_jobs where id = p_job_id for update;
  if not found then raise exception 'notification job not found' using errcode = 'P0002'; end if;
  if v_job.status <> 'failed' then raise exception 'only failed jobs can be retried' using errcode = '22023'; end if;
  select s.application_id into v_application_id
  from public.installments i join public.sales s on s.id = i.sale_id and s.store_id = i.store_id
  where i.id = v_job.installment_id and i.store_id = v_job.store_id;
  update public.notification_jobs
  set status = 'scheduled', attempts = 0, last_error_code = null, updated_at = now()
  where id = p_job_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_job.store_id, v_application_id, (select auth.uid()), 'notification.retry_requested',
    jsonb_build_object('channel', v_job.channel, 'job_id', v_job.id));
end;
$$;

create function public.set_default_addon_rate(p_rate_bps integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_rate_bps is null or p_rate_bps not between 0 and 10000 then
    raise exception 'rate must be between 0 and 100 percent' using errcode = '22023';
  end if;
  update public.platform_settings
  set default_addon_rate_bps = p_rate_bps, updated_by = (select auth.uid()), updated_at = now()
  where singleton;
end;
$$;

create function public.create_store(p_name text, p_slug text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  insert into public.stores (name, slug)
  values (trim(p_name), lower(trim(p_slug)))
  returning id into v_store_id;
  insert into public.audit_events (store_id, actor_id, event_type)
  values (v_store_id, (select auth.uid()), 'store.created');
  return v_store_id;
end;
$$;

create function public.assign_store_membership(p_user_id uuid, p_store_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  if p_role not in ('store_admin', 'store_staff') then
    raise exception 'invalid store role' using errcode = '22023';
  end if;
  if not exists (select 1 from public.stores where id = p_store_id and active) then
    raise exception 'active store required' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.user_memberships where user_id = p_user_id and role = 'operator') then
    raise exception 'an operator cannot be assigned to a store' using errcode = '22023';
  end if;
  if exists (select 1 from public.user_memberships where user_id = p_user_id and store_id is distinct from p_store_id) then
    raise exception 'user is already assigned to another store' using errcode = '23505';
  end if;
  insert into public.user_memberships (user_id, store_id, role, active)
  values (p_user_id, p_store_id, p_role, true)
  on conflict (user_id) do update set role = excluded.role, active = true;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.member_assigned', jsonb_build_object('target_user_id', p_user_id, 'role', p_role));
end;
$$;

create function public.set_store_membership_active(p_user_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_membership public.user_memberships;
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select * into v_membership from public.user_memberships where user_id = p_user_id for update;
  if not found or v_membership.role = 'operator' then
    raise exception 'store membership not found' using errcode = 'P0002';
  end if;
  update public.user_memberships set active = p_active where user_id = p_user_id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_membership.store_id, (select auth.uid()), 'store.member_status_changed',
    jsonb_build_object('target_user_id', p_user_id, 'active', p_active));
end;
$$;

create function public.set_store_active(p_store_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  update public.stores set active = p_active where id = p_store_id;
  if not found then raise exception 'store not found' using errcode = 'P0002'; end if;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (p_store_id, (select auth.uid()), 'store.status_changed', jsonb_build_object('active', p_active));
end;
$$;

create function public.register_installment_boleto(
  p_installment_id uuid,
  p_boleto_url text,
  p_digitable_line text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_installment public.installments;
  v_application_id uuid;
begin
  if (select private.current_store_id()) is null then
    raise exception 'store access required' using errcode = '42501';
  end if;
  if p_boleto_url is null or p_boleto_url !~ '^https://[^[:space:]]+$' or length(p_boleto_url) > 2048
    or length(coalesce(p_digitable_line, '')) > 120 then
    raise exception 'invalid boleto details' using errcode = '22023';
  end if;
  select * into v_installment from public.installments
  where id = p_installment_id and store_id = (select private.current_store_id())
  for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status <> 'scheduled' or v_installment.boleto_url is not null then
    raise exception 'installment already has a boleto or cannot be issued' using errcode = '22023';
  end if;
  update public.installments
  set status = 'issued', boleto_url = p_boleto_url, digitable_line = nullif(trim(p_digitable_line), ''), issued_at = now()
  where id = v_installment.id;
  select s.application_id into v_application_id
  from public.sales s where s.id = v_installment.sale_id and s.store_id = v_installment.store_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'boleto.registered',
    jsonb_build_object('installment_id', v_installment.id, 'installment_number', v_installment.installment_number));
end;
$$;

revoke all on function public.submit_application(uuid, jsonb) from public;
revoke all on function public.start_application_review(uuid) from public;
revoke all on function public.review_application(uuid, text, text, bigint, bigint, integer, integer, date) from public;
revoke all on function public.complete_sale(uuid, date) from public;
revoke all on function public.audit_document_access(uuid) from public;
revoke all on function public.claim_due_notification_jobs(text[], integer) from public, anon, authenticated;
revoke all on function public.finish_notification_job(uuid, boolean, text, text) from public, anon, authenticated;
revoke all on function public.retry_notification_job(uuid) from public;
revoke all on function public.register_installment_boleto(uuid, text, text) from public;
revoke all on function public.set_default_addon_rate(integer) from public;
revoke all on function public.create_store(text, text) from public;
revoke all on function public.assign_store_membership(uuid, uuid, text) from public;
revoke all on function public.set_store_membership_active(uuid, boolean) from public;
revoke all on function public.set_store_active(uuid, boolean) from public;
grant execute on function public.submit_application(uuid, jsonb) to authenticated;
grant execute on function public.start_application_review(uuid) to authenticated;
grant execute on function public.review_application(uuid, text, text, bigint, bigint, integer, integer, date) to authenticated;
grant execute on function public.complete_sale(uuid, date) to authenticated;
grant execute on function public.audit_document_access(uuid) to authenticated;
grant execute on function public.claim_due_notification_jobs(text[], integer) to service_role;
grant execute on function public.finish_notification_job(uuid, boolean, text, text) to service_role;
grant execute on function public.retry_notification_job(uuid) to authenticated;
grant execute on function public.register_installment_boleto(uuid, text, text) to authenticated;
grant execute on function public.set_default_addon_rate(integer) to authenticated;
grant execute on function public.create_store(text, text) to authenticated;
grant execute on function public.assign_store_membership(uuid, uuid, text) to authenticated;
grant execute on function public.set_store_membership_active(uuid, boolean) to authenticated;
grant execute on function public.set_store_active(uuid, boolean) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('application-documents', 'application-documents', false, 20971520, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy application_documents_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'application-documents'
    and (
      (select private.is_operator())
      or (
        split_part(name, '/', 1) = (select private.current_store_id())::text
        and exists (
          select 1 from public.applications a
          where a.id::text = split_part(name, '/', 2)
            and a.store_id = (select private.current_store_id())
        )
      )
    )
  );

create policy application_documents_storage_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'application-documents'
    and split_part(name, '/', 1) = (select private.current_store_id())::text
    and exists (
      select 1 from public.applications a
      where a.id::text = split_part(name, '/', 2)
        and a.store_id = (select private.current_store_id())
        and a.status in ('draft', 'needs_information')
    )
  );

create policy application_documents_storage_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'application-documents'
    and split_part(name, '/', 1) = (select private.current_store_id())::text
    and exists (
      select 1 from public.applications a
      where a.id::text = split_part(name, '/', 2)
        and a.store_id = (select private.current_store_id())
        and a.status in ('draft', 'needs_information')
    )
  );

do $$
begin
  alter publication supabase_realtime add table public.applications;
exception when duplicate_object then
  null;
end;
$$;

do $$
begin
  alter publication supabase_realtime add table public.user_notifications;
exception when duplicate_object then
  null;
end;
$$;

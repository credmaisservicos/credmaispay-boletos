-- No retention period is invented. New selection requires an administrator's explicit batch approval.
create table public.document_retention_policy (
  singleton boolean primary key default true check(singleton),
  attachment_days integer check(attachment_days between 1 and 36500),
  document_days integer check(document_days between 1 and 36500),
  expired_approval_days integer check(expired_approval_days between 1 and 36500),
  rejected_days integer check(rejected_days between 1 and 36500),
  automatic_enabled boolean not null default false check(not automatic_enabled),
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
insert into public.document_retention_policy(singleton) values(true);
alter table public.document_retention_policy enable row level security;
revoke all on public.document_retention_policy from public,anon,authenticated,service_role;
grant select on public.document_retention_policy to authenticated;
create policy document_retention_policy_admin_read on public.document_retention_policy for select to authenticated using((select private.operator_can('admin')));

alter table public.application_documents add column storage_removed_at timestamptz;
alter table public.customer_request_attachments add column storage_removed_at timestamptz;
alter table public.customer_requests add column retention_last_activity_at timestamptz not null default now();
update public.customer_requests r set retention_last_activity_at=greatest(r.created_at,r.responded_at,
  (select max(e.created_at) from public.customer_request_events e where e.request_id=r.id),
  (select max(a.created_at) from public.customer_request_attachments a where a.request_id=r.id));
alter table public.sales add column retention_closed_at timestamptz;
-- Unknown historical closure dates are conservatively counted from this migration, never from sale creation.
update public.sales s set retention_closed_at=coalesce((select max(e.created_at) from public.audit_events e
  where e.application_id=s.application_id and e.event_type in('sale.cancelled','sale.completed')),now()) where s.status in('paid','cancelled');

create table public.document_retention_jobs (
  id uuid primary key default gen_random_uuid(),
  kind text not null check(kind in('attachment','document')),
  target_id uuid not null,
  cpf text not null check(cpf ~ '^[0-9]{11}$'),
  store_id uuid references public.stores(id),
  application_id uuid references public.applications(id),
  bucket text not null check(bucket in('application-documents','customer-attachments')),
  object_path text not null,
  policy_version integer not null,
  eligible_at timestamptz not null,
  status text not null default 'queued' check(status in('queued','removing','done','skipped')),
  approved_by uuid not null references auth.users(id),
  reason text not null check(length(trim(reason)) between 3 and 300),
  attempts integer not null default 0,
  retry_at timestamptz not null default now(),
  last_error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create unique index document_retention_jobs_active_path on public.document_retention_jobs(bucket,object_path) where status in('queued','removing','done');
create index document_retention_jobs_worker on public.document_retention_jobs(status,retry_at);
create index document_retention_jobs_cpf on public.document_retention_jobs(cpf,status);
create index document_retention_jobs_store on public.document_retention_jobs(store_id);
create index document_retention_jobs_application on public.document_retention_jobs(application_id);
create index document_retention_jobs_approver on public.document_retention_jobs(approved_by);
alter table public.document_retention_jobs enable row level security;
revoke all on public.document_retention_jobs from public,anon,authenticated,service_role;
grant select on public.document_retention_jobs to authenticated;
create policy document_retention_jobs_admin_read on public.document_retention_jobs for select to authenticated using((select private.operator_can('admin')));

create function private.retention_customer_protected(p_cpf text)
returns boolean language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.customer_requests where cpf=p_cpf and status not in('closed','cancelled'))
    or exists(select 1 from public.lgpd_requests where cpf=p_cpf and status='open')
    or exists(select 1 from public.document_reviews r join public.application_documents d on d.id=r.document_id
      join public.applications a on a.id=d.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf and d.active)
    or exists(select 1 from public.applications a join public.customers c on c.id=a.customer_id where c.cpf=p_cpf
      and (a.status in('draft','submitted','in_review','needs_information') or (a.status='approved' and
        coalesce((select d.valid_until from public.application_decisions d where d.application_id=a.id and d.action='approved' order by d.created_at desc limit 1),current_date)>=current_date)))
    or exists(select 1 from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
      where c.cpf=p_cpf and (s.status='active' or s.entry_status='pending'
        or exists(select 1 from public.installments i where i.sale_id=s.id and i.status not in('paid','cancelled'))
        or exists(select 1 from public.agreements g where g.sale_id=s.id and g.status='active')
        or exists(select 1 from public.sale_contracts k where k.sale_id=s.id and k.status='pending')
        or exists(select 1 from public.store_payouts p where p.sale_id=s.id and p.status not in('completed','cancelled'))
        or exists(select 1 from public.sale_cancellation_requests r where r.sale_id=s.id and r.status='pending')))
    or exists(select 1 from public.provider_webhook_events e join public.bank_charge_history h on h.charge_id=e.charge_id
      left join public.installments i on h.target_kind='installment' and i.id=h.target_id
      left join public.agreement_installments ai on h.target_kind='agreement_installment' and ai.id=h.target_id
      left join public.agreements g on g.id=ai.agreement_id
      left join public.sale_payoffs p on h.target_kind='payoff' and p.id=h.target_id
      left join public.installment_bundles b on h.target_kind='bundle' and b.id=h.target_id
      join public.sales s on s.id=coalesce(i.sale_id,g.sale_id,p.sale_id,b.sale_id,case when h.target_kind='entry' then h.target_id end)
      join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id
      where c.cpf=p_cpf and e.outcome not in('installment_paid','entry_paid','agreement_installment_paid','payoff_paid','bundle_paid','duplicate')
        and not exists(select 1 from public.reconciliation_reviews r where r.kind='payment' and r.ref=e.id::text and r.reopened_at is null))
$$;
revoke all on function private.retention_customer_protected(text) from public,anon,authenticated,service_role;

create function private.retention_last_activity(p_cpf text)
returns timestamptz language sql stable security definer set search_path='' as $$
  select greatest(
    (select max(c.updated_at) from public.customers c where c.cpf=p_cpf),
    (select max(a.updated_at) from public.applications a join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(r.retention_last_activity_at) from public.customer_requests r where r.cpf=p_cpf),
    (select max(e.created_at) from public.customer_request_events e join public.customer_requests r on r.id=e.request_id where r.cpf=p_cpf),
    (select max(t.created_at) from public.customer_request_attachments t where t.cpf=p_cpf),
    (select max(d.created_at) from public.application_documents d join public.applications a on a.id=d.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(o.updated_at) from storage.objects o join public.application_documents d on o.bucket_id='application-documents' and o.name=d.object_path join public.applications a on a.id=d.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(o.updated_at) from storage.objects o join public.customer_request_attachments t on o.bucket_id='customer-attachments' and o.name=t.object_path where t.cpf=p_cpf),
    (select max(greatest(s.created_at,s.retention_closed_at,s.entry_paid_at)) from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(i.paid_at) from public.installments i join public.sales s on s.id=i.sale_id join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(i.paid_at) from public.agreement_installments i join public.agreements g on g.id=i.agreement_id join public.sales s on s.id=g.sale_id join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where c.cpf=p_cpf),
    (select max(r.resolved_at) from public.lgpd_requests r where r.cpf=p_cpf))
$$;
revoke all on function private.retention_last_activity(text) from public,anon,authenticated,service_role;

create function private.document_retention_candidates()
returns table(kind text,target_id uuid,cpf text,store_id uuid,application_id uuid,bucket text,object_path text,label text,eligible_at timestamptz)
language sql stable security definer set search_path='' as $$
  with policy as(select p.*,s.lgpd_retention_years from public.document_retention_policy p cross join public.platform_settings s where p.singleton and s.singleton),
  candidates as(
    select 'attachment'::text kind,t.id target_id,t.cpf,r.store_id,null::uuid application_id,'customer-attachments'::text bucket,t.object_path,
      'Anexo do atendimento '||left(r.id::text,8) label,
      greatest(r.retention_last_activity_at,t.created_at,private.retention_last_activity(t.cpf))+make_interval(days=>p.attachment_days) eligible_at
    from public.customer_request_attachments t join public.customer_requests r on r.id=t.request_id cross join policy p
    where t.storage_removed_at is null and r.status in('closed','cancelled') and p.attachment_days is not null
    union all
    select 'document',d.id,c.cpf,d.store_id,a.id,'application-documents',d.object_path,a.protocol||' · '||d.file_name,
      greatest(private.retention_last_activity(c.cpf),a.updated_at,d.created_at,
        (select max(x.created_at) from public.application_decisions x where x.application_id=a.id),
        case when a.status='approved' then (select max(x.valid_until)::timestamptz+interval '1 day' from public.application_decisions x where x.application_id=a.id and x.action='approved') end)
      + greatest(make_interval(days=>case when s.id is not null then p.document_days when a.status='approved' then p.expired_approval_days else p.rejected_days end),
        case when s.id is not null then make_interval(years=>p.lgpd_retention_years) else interval '0 days' end)
    from public.application_documents d join public.applications a on a.id=d.application_id join public.customers c on c.id=a.customer_id
      left join public.sales s on s.application_id=a.id cross join policy p
    where d.storage_removed_at is null and (
      (s.id is not null and s.status in('paid','cancelled') and s.retention_closed_at is not null and p.document_days is not null)
      or (s.id is null and a.status in('rejected','cancelled') and p.rejected_days is not null)
      or (s.id is null and a.status='approved' and p.expired_approval_days is not null and
        (select max(x.valid_until) from public.application_decisions x where x.application_id=a.id and x.action='approved')<current_date)))
  select x.* from candidates x where x.eligible_at<=now() and not private.retention_customer_protected(x.cpf)
$$;
revoke all on function private.document_retention_candidates() from public,anon,authenticated,service_role;

create function private.retention_charge_cpf(p_kind text,p_target uuid)
returns text language plpgsql security definer set search_path='' as $$
declare v_sale uuid; v_cpf text;
begin
  if p_kind='installment' then select sale_id into v_sale from public.installments where id=p_target;
  elsif p_kind='agreement_installment' then select g.sale_id into v_sale from public.agreement_installments i join public.agreements g on g.id=i.agreement_id where i.id=p_target;
  elsif p_kind='entry' then v_sale:=p_target;
  elsif p_kind='payoff' then select sale_id into v_sale from public.sale_payoffs where id=p_target;
  elsif p_kind='bundle' then select sale_id into v_sale from public.installment_bundles where id=p_target;
  end if;
  select c.cpf into v_cpf from public.sales s join public.applications a on a.id=s.application_id join public.customers c on c.id=a.customer_id where s.id=v_sale;
  return v_cpf;
end $$;
revoke all on function private.retention_charge_cpf(text,uuid) from public,anon,authenticated,service_role;

create function private.retention_row_cpf(p_table text,v_row jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare v_cpf text; v_sale uuid; v_app uuid;
begin
  if p_table in('customers','customer_requests','customer_request_attachments','lgpd_requests') then v_cpf:=v_row->>'cpf';
  elsif p_table='bank_charge_history' then v_cpf:=private.retention_charge_cpf(v_row->>'target_kind',(v_row->>'target_id')::uuid);
  elsif p_table='provider_webhook_events' then
    select private.retention_charge_cpf(h.target_kind,h.target_id) into v_cpf from public.bank_charge_history h where h.charge_id=v_row->>'charge_id';
  elsif p_table='reconciliation_reviews' then
    if v_row->>'kind'='payment' then
      select private.retention_charge_cpf(h.target_kind,h.target_id) into v_cpf from public.provider_webhook_events e
        join public.bank_charge_history h on h.charge_id=e.charge_id where e.id::text=v_row->>'ref';
    end if;
  elsif p_table='applications' then select cpf into v_cpf from public.customers where id=(v_row->>'customer_id')::uuid;
  elsif p_table in('application_documents','application_decisions','document_reviews') then v_app:=(v_row->>'application_id')::uuid;
  elsif p_table='customer_request_events' then select cpf into v_cpf from public.customer_requests where id=(v_row->>'request_id')::uuid;
  else
    if p_table='sales' then v_app:=(v_row->>'application_id')::uuid;
    elsif p_table='agreement_installments' then select sale_id into v_sale from public.agreements where id=(v_row->>'agreement_id')::uuid;
    else v_sale:=(v_row->>'sale_id')::uuid; end if;
    if v_app is null then select application_id into v_app from public.sales where id=v_sale; end if;
  end if;
  if v_cpf is null then select c.cpf into v_cpf from public.applications a join public.customers c on c.id=a.customer_id where a.id=v_app; end if;
  return v_cpf;
end $$;
revoke all on function private.retention_row_cpf(text,jsonb) from public,anon,authenticated,service_role;

-- The gate persists until Storage absence is proven; an HTTP timeout never unlocks a case.
create function private.guard_document_retention()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_row jsonb; v_cpf text; v_cpfs text[]:='{}';
begin
  if tg_op<>'INSERT' then v_cpfs:=array_append(v_cpfs,private.retention_row_cpf(tg_table_name,to_jsonb(old))); end if;
  if tg_op<>'DELETE' then v_cpfs:=array_append(v_cpfs,private.retention_row_cpf(tg_table_name,to_jsonb(new))); end if;
  v_row:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
  for v_cpf in select distinct x from unnest(v_cpfs) x where x is not null order by x loop
    if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(v_cpf,127)) then
      raise exception 'retention concurrent change; retry transaction' using errcode='40001'; end if;
    if exists(select 1 from public.document_retention_jobs j where j.cpf=v_cpf and j.status='removing') then
      if tg_op='UPDATE' and tg_table_name in('application_documents','customer_request_attachments')
        and (select auth.role())='service_role' and v_row->>'storage_removed_at' is not null
        and (v_row-'storage_removed_at'-'active')=(to_jsonb(old)-'storage_removed_at'-'active')
        and exists(select 1 from public.document_retention_jobs j where j.target_id=(v_row->>'id')::uuid and j.status='removing') then return new; end if;
      raise exception 'document retention in progress; retry after storage confirmation' using errcode='55000';
    end if;
  end loop;
  if tg_op='UPDATE' and tg_table_name='customer_requests' then new.retention_last_activity_at:=now(); end if;
  if tg_table_name='sales' and tg_op='UPDATE' then
    if new.status is distinct from old.status then new.retention_closed_at:=case when new.status in('paid','cancelled') then now() else null end; end if;
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.guard_document_retention() from public,anon,authenticated,service_role;
create trigger retention_guard_customers before insert or update or delete on public.customers for each row execute function private.guard_document_retention();
create trigger retention_guard_applications before insert or update or delete on public.applications for each row execute function private.guard_document_retention();
create trigger retention_guard_documents before insert or update or delete on public.application_documents for each row execute function private.guard_document_retention();
create trigger retention_guard_decisions before insert or update or delete on public.application_decisions for each row execute function private.guard_document_retention();
create trigger retention_guard_reviews before insert or update or delete on public.document_reviews for each row execute function private.guard_document_retention();
create trigger retention_guard_requests before insert or update or delete on public.customer_requests for each row execute function private.guard_document_retention();
create trigger retention_guard_request_events before insert or update or delete on public.customer_request_events for each row execute function private.guard_document_retention();
create trigger retention_guard_attachments before insert or update or delete on public.customer_request_attachments for each row execute function private.guard_document_retention();
create trigger retention_guard_sales before insert or update or delete on public.sales for each row execute function private.guard_document_retention();
create trigger retention_guard_installments before insert or update or delete on public.installments for each row execute function private.guard_document_retention();
create trigger retention_guard_agreements before insert or update or delete on public.agreements for each row execute function private.guard_document_retention();
create trigger retention_guard_agreement_installments before insert or update or delete on public.agreement_installments for each row execute function private.guard_document_retention();
create trigger retention_guard_contracts before insert or update or delete on public.sale_contracts for each row execute function private.guard_document_retention();
create trigger retention_guard_cancellations before insert or update or delete on public.sale_cancellation_requests for each row execute function private.guard_document_retention();
create trigger retention_guard_lgpd before insert or update or delete on public.lgpd_requests for each row execute function private.guard_document_retention();
create trigger retention_guard_bank_events before insert or update or delete on public.provider_webhook_events for each row execute function private.guard_document_retention();
create trigger retention_guard_charge_history before insert or update or delete on public.bank_charge_history for each row execute function private.guard_document_retention();
create trigger retention_guard_reconciliation before insert or update or delete on public.reconciliation_reviews for each row execute function private.guard_document_retention();
create trigger retention_guard_payouts before insert or update or delete on public.store_payouts for each row execute function private.guard_document_retention();

create function private.retention_storage_cpf(p_bucket text,p_name text)
returns text language plpgsql security definer set search_path='' as $$
declare v_cpf text;
begin
  if p_bucket='customer-attachments' then
    select cpf into v_cpf from public.customer_request_attachments where object_path=p_name;
    if v_cpf is null and p_name ~ '^requests/[0-9a-f-]{36}/' then select cpf into v_cpf from public.customer_requests where id=split_part(p_name,'/',2)::uuid; end if;
    if v_cpf is null and p_name ~ '^[0-9]{11}/' then v_cpf:=split_part(p_name,'/',1); end if;
  elsif p_bucket='application-documents' and p_name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/' then
    select c.cpf into v_cpf from public.applications a join public.customers c on c.id=a.customer_id where a.id=split_part(p_name,'/',2)::uuid;
  end if;
  return v_cpf;
end $$;
revoke all on function private.retention_storage_cpf(text,text) from public,anon,authenticated,service_role;

create function private.guard_retained_storage_path()
returns trigger language plpgsql security definer set search_path='' as $$
declare v_cpf text; v_cpfs text[];
begin
  v_cpfs:=array[private.retention_storage_cpf(new.bucket_id,new.name)];
  if tg_op='UPDATE' then v_cpfs:=array_append(v_cpfs,private.retention_storage_cpf(old.bucket_id,old.name)); end if;
  for v_cpf in select distinct x from unnest(v_cpfs) x where x is not null order by x loop
    if not pg_catalog.pg_try_advisory_xact_lock(pg_catalog.hashtextextended(v_cpf,127)) then
      raise exception 'retention concurrent upload; retry transaction' using errcode='40001'; end if;
    if exists(select 1 from public.document_retention_jobs where cpf=v_cpf and status='removing') then
      raise exception 'document retention in progress; retry after storage confirmation' using errcode='55000'; end if;
  end loop;
  if tg_op='UPDATE' then
    if exists(select 1 from public.document_retention_jobs j where j.bucket=old.bucket_id and j.object_path=old.name and j.status in('removing','done')) then
      raise exception 'retired storage path cannot change' using errcode='55000'; end if;
  end if;
  if exists(select 1 from public.document_retention_jobs j where j.bucket=new.bucket_id and j.object_path=new.name and j.status in('removing','done')) then
    raise exception 'retired storage path cannot be reused' using errcode='55000'; end if;
  return new;
end $$;
revoke all on function private.guard_retained_storage_path() from public,anon,authenticated,service_role;
create trigger retention_guard_storage before insert or update on storage.objects for each row execute function private.guard_retained_storage_path();

create function public.document_retention_preview()
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not(select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  return jsonb_build_object('policy',(select to_jsonb(p) from public.document_retention_policy p where singleton),
    'eligible_count',(select count(*) from private.document_retention_candidates() c where not exists(select 1 from public.document_retention_jobs j where j.bucket=c.bucket and j.object_path=c.object_path and j.status in('queued','removing','done'))),
    'items',coalesce((select jsonb_agg(to_jsonb(t)-'cpf'-'object_path') from(select c.* from private.document_retention_candidates() c where not exists(select 1 from public.document_retention_jobs j where j.bucket=c.bucket and j.object_path=c.object_path and j.status in('queued','removing','done')) order by c.eligible_at,c.target_id limit 100)t),'[]'::jsonb),
    'jobs',coalesce((select jsonb_agg(to_jsonb(t)) from(select id,kind,status,attempts,last_error,created_at,finished_at,reason from public.document_retention_jobs order by created_at desc,id limit 100)t),'[]'::jsonb));
end $$;
revoke all on function public.document_retention_preview() from public,anon;
grant execute on function public.document_retention_preview() to authenticated;

create function public.configure_document_retention(p_attachment_days integer,p_document_days integer,p_approval_days integer,p_rejected_days integer,p_version integer,p_reason text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not(select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 300 then raise exception 'reason required' using errcode='22023'; end if;
  update public.document_retention_policy set attachment_days=p_attachment_days,document_days=p_document_days,expired_approval_days=p_approval_days,rejected_days=p_rejected_days,
    version=version+1,updated_at=now(),updated_by=(select auth.uid()) where singleton and version=p_version;
  if not found then raise exception 'policy changed' using errcode='22023'; end if;
  insert into public.audit_events(actor_id,event_type,details) values((select auth.uid()),'retention.policy_changed',jsonb_build_object('attachment_days',p_attachment_days,'document_days',p_document_days,'expired_approval_days',p_approval_days,'rejected_days',p_rejected_days,'automatic',false,'reason',trim(p_reason)));
end $$;
revoke all on function public.configure_document_retention(integer,integer,integer,integer,integer,text) from public,anon;
grant execute on function public.configure_document_retention(integer,integer,integer,integer,integer,text) to authenticated;

create function public.approve_document_retention_batch(p_keys text[],p_version integer,p_reason text)
returns integer language plpgsql security definer set search_path='' as $$
declare c record; v_count integer:=0;
begin
  if not(select private.operator_can('admin')) then raise exception 'admin required' using errcode='42501'; end if;
  if coalesce(cardinality(p_keys),0) not between 1 and 25 or length(trim(coalesce(p_reason,''))) not between 3 and 300 then raise exception 'selection and reason required' using errcode='22023'; end if;
  perform 1 from public.document_retention_policy where singleton and version=p_version for update;
  if not found then raise exception 'policy changed' using errcode='22023'; end if;
  for c in select x.* from private.document_retention_candidates() x where x.kind||':'||x.target_id::text=any(p_keys) order by x.cpf,x.target_id loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(c.cpf,127));
    if private.retention_customer_protected(c.cpf) then raise exception 'case changed' using errcode='22023'; end if;
    insert into public.document_retention_jobs(kind,target_id,cpf,store_id,application_id,bucket,object_path,policy_version,eligible_at,approved_by,reason)
    values(c.kind,c.target_id,c.cpf,c.store_id,c.application_id,c.bucket,c.object_path,p_version,c.eligible_at,(select auth.uid()),trim(p_reason)) on conflict do nothing;
    if found then v_count:=v_count+1; end if;
  end loop;
  if v_count<>cardinality(p_keys) then raise exception 'selection changed' using errcode='22023'; end if;
  insert into public.audit_events(actor_id,event_type,details) values((select auth.uid()),'retention.batch_approved',jsonb_build_object('keys',p_keys,'count',v_count,'policy_version',p_version,'reason',trim(p_reason)));
  return v_count;
end $$;
revoke all on function public.approve_document_retention_batch(text[],integer,text) from public,anon;
grant execute on function public.approve_document_retention_batch(text[],integer,text) to authenticated;

create function public.claim_document_retention(p_limit integer default 5)
returns table(id uuid,bucket text,object_path text,object_present boolean)
language plpgsql security definer set search_path='' as $$
declare j public.document_retention_jobs;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  perform 1 from public.document_retention_policy where singleton for share;
  perform 1 from public.platform_settings where singleton for share;
  for j in select x.* from public.document_retention_jobs x where x.status in('queued','removing') and x.retry_at<=now()
    order by x.retry_at,x.id for update skip locked limit least(greatest(coalesce(p_limit,5),1),10) loop
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(j.cpf,127));
    if j.status='queued' and (j.policy_version<>(select version from public.document_retention_policy where singleton)
      or not exists(select 1 from public.user_memberships m where m.user_id=j.approved_by and m.role='operator' and m.operator_role='admin' and m.active)
      or not exists(select 1 from private.document_retention_candidates() c where c.kind=j.kind and c.target_id=j.target_id and c.object_path=j.object_path)) then
      update public.document_retention_jobs set status='skipped',last_error='case_or_policy_changed',finished_at=now() where document_retention_jobs.id=j.id;
      insert into public.audit_events(store_id,application_id,event_type,details) values(j.store_id,j.application_id,'retention.skipped',jsonb_build_object('job_id',j.id,'reason','case_or_policy_changed'));
      continue;
    end if;
    update public.document_retention_jobs set status='removing',attempts=attempts+1,retry_at=now()+interval '3 minutes' where document_retention_jobs.id=j.id;
    return query select j.id,j.bucket,j.object_path,exists(select 1 from storage.objects o where o.bucket_id=j.bucket and o.name=j.object_path);
  end loop;
end $$;
revoke all on function public.claim_document_retention(integer) from public,anon,authenticated;
grant execute on function public.claim_document_retention(integer) to service_role;

create function public.finish_document_retention(p_id uuid,p_error text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare j public.document_retention_jobs;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  select * into j from public.document_retention_jobs where id=p_id for update;
  if not found or j.status<>'removing' then return false; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(j.cpf,127));
  if exists(select 1 from storage.objects o where o.bucket_id=j.bucket and o.name=j.object_path) then
    update public.document_retention_jobs set last_error=left(coalesce(p_error,'storage_absence_not_proven'),200),retry_at=now()+interval '10 minutes' where id=p_id;
    return false;
  end if;
  if j.kind='document' then update public.application_documents set storage_removed_at=now(),active=false where id=j.target_id and object_path=j.object_path;
  else update public.customer_request_attachments set storage_removed_at=now() where id=j.target_id and object_path=j.object_path; end if;
  if not found then raise exception 'retention metadata changed' using errcode='22023'; end if;
  update public.document_retention_jobs set status='done',finished_at=now(),last_error=null where id=p_id;
  insert into public.audit_events(store_id,application_id,event_type,details) values(j.store_id,j.application_id,'retention.storage_removed',jsonb_build_object('job_id',j.id,'kind',j.kind,'target_id',j.target_id,'approved_by',j.approved_by,'reason',j.reason,'storage_absence_verified',true));
  return true;
end $$;
revoke all on function public.finish_document_retention(uuid,text) from public,anon,authenticated;
grant execute on function public.finish_document_retention(uuid,text) to service_role;

-- Preserve the legacy cron interface while disabling its automatic, destructive 90-day purge.
create or replace function public.purge_expired_application_documents(p_limit integer default 200)
returns integer language plpgsql security definer set search_path='' as $$
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  return 0;
end $$;

create or replace function public.customer_request_details(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token);
begin
  if v_cpf is null then return null; end if;
  return jsonb_build_object(
    'events',coalesce((select jsonb_agg(to_jsonb(t)) from(select e.id,e.request_id,e.actor_kind,e.event_type,e.body,e.created_at from public.customer_request_events e join public.customer_requests r on r.id=e.request_id where r.cpf=v_cpf order by e.created_at desc,e.id limit 1000)t),'[]'::jsonb),
    'attachments',coalesce((select jsonb_agg(to_jsonb(t)) from(select a.id,a.request_id,a.mime_type,a.file_size_bytes,a.created_at,a.superseded_by,a.storage_removed_at from public.customer_request_attachments a where a.cpf=v_cpf order by a.created_at desc limit 1000)t),'[]'::jsonb));
end $$;

revoke all on function public.customer_request_details(text) from public,anon,authenticated,service_role;
grant execute on function public.customer_request_details(text) to anon,authenticated;

create or replace function public.customer_attachment_access(p_token text,p_id uuid)
returns text language plpgsql security definer set search_path='' as $$
declare v_cpf text:=private.customer_session_cpf(p_token); a public.customer_request_attachments;
begin
  if (select auth.role())<>'service_role' then raise exception 'service role required' using errcode='42501'; end if;
  if v_cpf is null then return null; end if;
  select * into a from public.customer_request_attachments where id=p_id and cpf=v_cpf;
  if not found then return null; end if;
  insert into public.audit_events(event_type,details) values('customer_attachment.customer_accessed',jsonb_build_object('attachment_id',a.id,'request_id',a.request_id));
  if a.storage_removed_at is not null then return '__retention_removed__'; end if;
  return a.object_path;
end $$;
revoke all on function public.customer_attachment_access(text,uuid) from public,anon,authenticated;
grant execute on function public.customer_attachment_access(text,uuid) to service_role;

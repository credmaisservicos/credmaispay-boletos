-- Audit remediation: close cross-unit authorization gaps and make worker queues claimable.

-- A-01: storage policies must not recurse through application_documents RLS.
create or replace function private.application_document_registered(p_object_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.application_documents d where d.object_path = p_object_path
  )
$$;
revoke all on function private.application_document_registered(text) from public, anon;
grant execute on function private.application_document_registered(text) to authenticated;

drop policy application_documents_storage_read on storage.objects;
create policy application_documents_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'application-documents'
    and (select private.unit_application_open(split_part(name, '/', 1), split_part(name, '/', 2)))
    and not (select private.application_document_registered(name))
  );
drop policy application_documents_storage_insert on storage.objects;
create policy application_documents_storage_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'application-documents'
    and (select private.unit_application_open(split_part(name, '/', 1), split_part(name, '/', 2)))
  );
drop policy application_documents_storage_delete on storage.objects;
create policy application_documents_storage_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'application-documents'
    and (select private.unit_application_open(split_part(name, '/', 1), split_part(name, '/', 2)))
    and not (select private.application_document_registered(name))
  );

-- A-02: a store role must have the matching capability to create or edit a customer.
drop policy customers_insert on public.customers;
create policy customers_insert on public.customers for insert to authenticated
  with check (
    store_id = (select private.current_store_id())
    and created_by = (select auth.uid())
    and ((select private.is_operator()) or (select private.store_can('vender')) or (select private.store_can('clientes')))
  );
drop policy customers_update on public.customers;
create policy customers_update on public.customers for update to authenticated
  using (
    store_id = (select private.current_store_id())
    and ((select private.is_operator()) or (select private.store_can('clientes')))
  )
  with check (
    store_id = (select private.current_store_id())
    and ((select private.is_operator()) or (select private.store_can('clientes')))
  );

-- A-03: keep the implementation private and gate the public RPC by the active unit capability.
alter function public.submit_application(uuid, jsonb) set schema private;
revoke all on function private.submit_application(uuid, jsonb) from public, anon, authenticated;
create or replace function public.submit_application(p_application_id uuid, p_documents jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (select private.is_operator()) and not (select private.store_can('vender')) then
    raise exception 'store access required' using errcode = '42501';
  end if;
  if not (select private.unit_application_open((select private.current_store_id())::text, p_application_id::text)) then
    raise exception 'application not editable' using errcode = '42501';
  end if;
  perform private.submit_application(p_application_id, p_documents);
end;
$$;
revoke all on function public.submit_application(uuid, jsonb) from public, anon;
grant execute on function public.submit_application(uuid, jsonb) to authenticated;

-- A-08: a capacity snapshot includes every decision input and the resulting decision.
create or replace function public.save_capacity_snapshot(p_application_id uuid, p_policy text, p_status text, p_document_ids uuid[], p_income bigint, p_expenses bigint, p_surplus bigint, p_cap bigint, p_result jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_store uuid;
  v_last public.application_capacity_snapshots;
  v_version integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select store_id into v_store from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  select * into v_last from public.application_capacity_snapshots where application_id = p_application_id order by version desc limit 1;
  if found and v_last.policy_version = p_policy and v_last.status = p_status and v_last.document_ids = p_document_ids
    and v_last.income_cents is not distinct from p_income and v_last.expenses_cents = p_expenses
    and v_last.surplus_cents is not distinct from p_surplus and v_last.cap_cents is not distinct from p_cap
    and v_last.result is not distinct from p_result then
    return v_last.version;
  end if;
  v_version := coalesce(v_last.version, 0) + 1;
  insert into public.application_capacity_snapshots (application_id, store_id, version, policy_version, status, document_ids, income_cents, expenses_cents, surplus_cents, cap_cents, result)
  values (p_application_id, v_store, v_version, p_policy, p_status, p_document_ids, p_income, p_expenses, p_surplus, p_cap, p_result);
  return v_version;
end; $$;
revoke all on function public.save_capacity_snapshot(uuid, text, text, uuid[], bigint, bigint, bigint, bigint, jsonb) from public, anon, authenticated;
grant execute on function public.save_capacity_snapshot(uuid, text, text, uuid[], bigint, bigint, bigint, bigint, jsonb) to service_role;

-- A-07: queue all open installments, including overdue ones; the server clamps the charge due date to today.
create or replace function public.carnet_installments_to_issue(p_today date, p_limit integer default 24)
returns table (installment_id uuid) language sql stable security definer set search_path = '' as $$
  select i.id from public.installments i
  join public.sales s on s.id = i.sale_id
  join public.sale_contracts c on c.sale_id = s.id and c.status = 'accepted'
  where s.status = 'active' and s.entry_status in ('paid', 'not_required')
    and i.status not in ('paid', 'cancelled') and i.agreement_id is null
    and i.boleto_url is null and i.provider_charge_id is null
    and not exists (select 1 from public.pix_automatic_authorizations a where a.sale_id = s.id
      and (a.status = 'active' or (a.status = 'created' and a.expires_at > now())))
    and not exists (select 1 from public.asaas_operations o where o.kind = 'charge' and o.target_reference = 'installment:' || i.id::text
      and o.state in ('creating', 'uncertain', 'rejected') and o.updated_at > now() - interval '6 hours')
  order by i.due_on, i.installment_number
  limit least(greatest(coalesce(p_limit, 24), 1), 100);
$$;
revoke all on function public.carnet_installments_to_issue(date, integer) from public, anon, authenticated;
grant execute on function public.carnet_installments_to_issue(date, integer) to service_role;

create or replace function public.agreement_installments_to_issue(p_today date, p_limit integer default 24)
returns table (agreement_installment_id uuid) language sql stable security definer set search_path = '' as $$
  select i.id from public.agreement_installments i
  join public.agreements a on a.id = i.agreement_id and a.status = 'active'
  join public.sales s on s.id = a.sale_id and s.status = 'active'
  where i.status = 'open' and i.boleto_url is null and i.pix_charge_id is null
    and not exists (select 1 from public.asaas_operations o where o.kind = 'charge' and o.target_reference = 'agreement_installment:' || i.id::text
      and o.state in ('creating', 'uncertain', 'rejected') and o.updated_at > now() - interval '6 hours')
  order by i.due_on, i.number
  limit least(greatest(coalesce(p_limit, 24), 1), 100);
$$;
revoke all on function public.agreement_installments_to_issue(date, integer) from public, anon, authenticated;
grant execute on function public.agreement_installments_to_issue(date, integer) to service_role;

-- A-05: a retry after review persistence failed must replay the stored outcome, not hide it as duplicate.
create or replace function public.record_provider_payment(p_provider text, p_event_id text, p_charge_id text, p_amount_cents bigint, p_paid_at timestamptz)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_outcome text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_provider is distinct from 'asaas' or length(coalesce(p_event_id, '')) not between 1 and 200
    or length(coalesce(p_charge_id, '')) not between 1 and 120 or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid payment event' using errcode = '22023';
  end if;
  insert into public.provider_webhook_events(provider, event_id, charge_id, amount_cents, provider_paid_at)
  values (p_provider, p_event_id, p_charge_id, p_amount_cents, coalesce(p_paid_at, now()))
  on conflict (provider, event_id) do nothing returning id into v_id;
  if v_id is null then
    select outcome into v_outcome from public.provider_webhook_events where provider = p_provider and event_id = p_event_id;
    return coalesce(v_outcome, 'duplicate');
  end if;
  v_outcome := private.apply_bank_payment(p_charge_id, p_amount_cents, p_paid_at);
  update public.provider_webhook_events set processed_at = now(), outcome = v_outcome where id = v_id;
  return v_outcome;
end $$;
revoke all on function public.record_provider_payment(text, text, text, bigint, timestamptz) from public, anon, authenticated;
grant execute on function public.record_provider_payment(text, text, text, bigint, timestamptz) to service_role;

-- A-09/A-10: database-backed queue selection and short-lived atomic claims.
create table if not exists public.application_ai_review_claims (
  application_id uuid primary key references public.applications(id) on delete cascade,
  worker_id text not null check (length(worker_id) between 1 and 120),
  claimed_at timestamptz not null default now(),
  expires_at timestamptz not null
);
alter table public.application_ai_review_claims enable row level security;
revoke all on public.application_ai_review_claims from public, anon, authenticated;

create or replace function public.ai_review_queue(p_limit integer default 50)
returns table (id uuid, store_id uuid)
language sql stable security definer set search_path = '' as $$
  select a.id, a.store_id
  from public.applications a
  where a.status in ('submitted', 'in_review')
    and not exists (select 1 from public.application_ai_reviews r where r.application_id = a.id)
    and not exists (select 1 from public.application_ai_review_claims c where c.application_id = a.id and c.expires_at > now())
  order by a.submitted_at nulls last, a.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;
revoke all on function public.ai_review_queue(integer) from public, anon, authenticated;
grant execute on function public.ai_review_queue(integer) to service_role;

create or replace function public.claim_ai_review(p_application_id uuid, p_worker_id text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if exists (select 1 from public.application_ai_reviews where application_id = p_application_id)
    or not exists (select 1 from public.applications where id = p_application_id and status in ('submitted', 'in_review')) then return false; end if;
  insert into public.application_ai_review_claims as c (application_id, worker_id, claimed_at, expires_at)
  values (p_application_id, coalesce(left(nullif(p_worker_id, ''), 120), 'cron'), now(), now() + interval '10 minutes')
  on conflict (application_id) do update set worker_id = excluded.worker_id, claimed_at = excluded.claimed_at, expires_at = excluded.expires_at
    where c.expires_at <= now() and not exists (select 1 from public.application_ai_reviews r where r.application_id = p_application_id);
  get diagnostics v_count = row_count;
  return v_count = 1;
end; $$;
revoke all on function public.claim_ai_review(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_ai_review(uuid, text) to service_role;

create or replace function public.release_ai_review_claim(p_application_id uuid, p_worker_id text)
returns void language sql security definer set search_path = '' as $$
  delete from public.application_ai_review_claims where application_id = p_application_id and worker_id = p_worker_id
$$;
revoke all on function public.release_ai_review_claim(uuid, text) from public, anon, authenticated;
grant execute on function public.release_ai_review_claim(uuid, text) to service_role;

create or replace function public.statement_extraction_queue(p_limit integer default 40)
returns table (id uuid, application_id uuid, store_id uuid, document_type text, file_name text, mime_type text, file_size_bytes bigint, object_path text, statement_month date)
language sql stable security definer set search_path = '' as $$
  select d.id, d.application_id, d.store_id, d.document_type, d.file_name, d.mime_type, d.file_size_bytes, d.object_path, d.statement_month
  from public.application_documents d
  join public.applications a on a.id = d.application_id
  left join public.application_statement_runs r on r.document_id = d.id
  where d.active and d.document_type = 'bank_statement'
    and a.status in ('submitted', 'in_review')
    and (r.document_id is null or (r.status = 'failed' and r.attempts < 3) or (r.status = 'processing' and r.attempts < 3 and r.started_at < now() - interval '10 minutes'))
  order by a.submitted_at nulls last, d.created_at, d.id
  limit least(greatest(coalesce(p_limit, 40), 1), 200);
$$;
revoke all on function public.statement_extraction_queue(integer) from public, anon, authenticated;
grant execute on function public.statement_extraction_queue(integer) to service_role;

-- Store module improvements:
-- 1. Resubmission after "needs_information" only replaces the documents the store sends again; the
--    other active documents stay. Each document group sent (identity, address, the three bank
--    statements, income) replaces the whole group, and the completeness check still runs at the end.
-- 2. store_expected_payout: what the store still receives from open installments and unpaid entries
--    of active sales, using the same cumulative rounding as the real payouts.

create or replace function public.submit_application(p_application_id uuid, p_documents jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_application public.applications;
  v_document record;
  v_prefix text;
  v_count integer;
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

  if jsonb_typeof(p_documents) <> 'array' then
    raise exception 'invalid document list' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_documents);
  -- A first submission sends the full set; a resubmission may send only the replaced groups.
  if (v_application.status = 'draft' and v_count not between 6 and 7)
    or (v_application.status = 'needs_information' and v_count > 7) then
    raise exception 'invalid document list' using errcode = '22023';
  end if;

  v_prefix := v_application.store_id::text || '/' || v_application.id::text || '/';

  -- Replace whole groups present in the new list.
  update public.application_documents d
  set active = false
  where d.application_id = v_application.id
    and d.active
    and (case when d.document_type in ('payslip', 'other_income') then 'income' else d.document_type end) in (
      select case when x.document_type in ('payslip', 'other_income') then 'income' else x.document_type end
      from jsonb_to_recordset(p_documents) as x(document_type text)
    );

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
    or (select count(distinct d.statement_month) from public.application_documents d where d.application_id = p_application_id and d.document_type = 'bank_statement' and d.active) <> 3
    or (select count(*) from public.application_documents d where d.application_id = p_application_id and d.document_type in ('payslip', 'other_income') and d.active) < 1 then
    raise exception 'required documents are missing' using errcode = '23514';
  end if;

  update public.applications set status = 'submitted', submitted_at = now(), updated_at = now()
  where id = p_application_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_application.store_id, p_application_id, (select auth.uid()), 'application.submitted',
    jsonb_build_object('document_count', v_count, 'resubmission', v_application.status = 'needs_information'));
  insert into public.user_notifications (user_id, store_id, application_id, event_type)
  select m.user_id, v_application.store_id, p_application_id, 'application.submitted'
  from public.user_memberships as m
  where m.role = 'operator' and m.active;
end;
$$;

create function public.store_expected_payout(p_store_id uuid default null)
returns table (expected_cents bigint, open_installments bigint, next_due_on date)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_store uuid := coalesce(p_store_id, (select private.current_store_id()));
begin
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not (select private.is_operator()) and v_store is distinct from (select private.current_store_id()) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  return query
  with open_items as (
    select i.sale_id, i.due_on, r.before_cents, r.upto_cents, s.entry_cents
    from public.installments i
    join public.sales s on s.id = i.sale_id
    cross join lateral private.installment_principal_range(i.id) r
    where i.store_id = v_store and s.status = 'active' and i.status not in ('paid', 'cancelled')
  ), installment_share as (
    select coalesce(sum(private.net_payout_cents(o.sale_id, o.entry_cents + o.before_cents, o.entry_cents + o.upto_cents)), 0) as cents,
      count(*) as items, min(o.due_on) as next_due
    from open_items o
  ), entry_share as (
    select coalesce(sum(private.net_payout_cents(s.id, 0, s.entry_cents)), 0) as cents
    from public.sales s
    where s.store_id = v_store and s.status = 'active' and s.entry_status = 'pending' and s.entry_cents > 0
  )
  select (i.cents + e.cents)::bigint, i.items::bigint, i.next_due from installment_share i cross join entry_share e;
end;
$$;

revoke all on function public.store_expected_payout(uuid) from public, anon;
grant execute on function public.store_expected_payout(uuid) to authenticated;

-- 3. Customer data analysed by the operator cannot change behind the decision: a customer with a
--    request under analysis or approved (sale not completed yet) is read-only, and a request keeps
--    its customer once it was submitted.
create function private.lock_customer_under_review()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) = 'service_role' then return new; end if;
  if exists (
    select 1 from public.applications a
    where a.customer_id = old.id
      and (
        a.status in ('submitted', 'in_review')
        or (a.status = 'approved' and exists (
          select 1 from public.application_decisions d
          where d.application_id = a.id and d.action = 'approved'
            and d.valid_until >= (now() at time zone 'America/Sao_Paulo')::date
            and d.created_at = (select max(d2.created_at) from public.application_decisions d2 where d2.application_id = a.id)
        ))
      )
  ) then
    raise exception 'customer has a request under review or approved' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger customers_lock_under_review
  before update on public.customers
  for each row execute function private.lock_customer_under_review();

create function private.lock_application_customer()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.customer_id is distinct from old.customer_id and old.submitted_at is not null then
    raise exception 'the customer of a submitted request cannot change' using errcode = '55000';
  end if;
  return new;
end;
$$;

create trigger applications_lock_customer
  before update of customer_id on public.applications
  for each row execute function private.lock_application_customer();

revoke all on function private.lock_customer_under_review() from public;
revoke all on function private.lock_application_customer() from public;

-- 4. Registered documents are only read through the app route, which records the access and signs
--    a short URL server-side. Direct storage reads are limited to the store's own uploads that are
--    not registered yet (needed by the upload/cleanup flow).
drop policy application_documents_storage_read on storage.objects;
create policy application_documents_storage_read on storage.objects for select to authenticated
  using (
    bucket_id = 'application-documents'
    and split_part(name, '/', 1) = (select private.current_store_id())::text
    and exists (
      select 1 from public.applications a
      where a.id::text = split_part(name, '/', 2)
        and a.store_id = (select private.current_store_id())
        and a.status in ('draft', 'needs_information')
    )
    and not exists (select 1 from public.application_documents d where d.object_path = name)
  );

-- 5. Uploads never registered as a document (abandoned or duplicated submissions), older than one
--    day. The authenticated cron removes them through the Storage API.
create function public.orphan_document_objects(p_limit integer default 100)
returns table (object_name text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name
  from storage.objects o
  where o.bucket_id = 'application-documents'
    and o.created_at < now() - interval '1 day'
    and not exists (select 1 from public.application_documents d where d.object_path = o.name)
  order by o.created_at
  limit least(greatest(coalesce(p_limit, 100), 1), 500);
$$;

revoke all on function public.orphan_document_objects(integer) from public, anon, authenticated;
grant execute on function public.orphan_document_objects(integer) to service_role;

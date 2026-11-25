-- The individual customer remains the representative. The approved company is the sale's debtor.
alter table public.applications
  add column buyer_company jsonb,
  add column company_rep_verification jsonb;
alter table public.pre_applications add column buyer_company jsonb;
alter table public.sales add column buyer_company jsonb;
grant update (buyer_company) on public.applications to authenticated;

create function private.validate_company_buyer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'applications' then
    if tg_op = 'INSERT' then
      new.company_rep_verification := null;
    elsif old.submitted_at is not null and new.buyer_company is distinct from old.buyer_company then
      raise exception 'submitted company buyer cannot change' using errcode = '55000';
    end if;
    if new.buyer_company is not null and new.status = 'approved' then
      if (select auth.role()) is distinct from 'authenticated'
        or new.company_rep_verification->>'verified_by' is distinct from (select auth.uid())::text then
        if tg_op = 'INSERT' or old.status is distinct from 'approved' then
          raise exception 'company representative must be verified' using errcode = '42501';
        end if;
      end if;
    end if;
    if tg_op = 'UPDATE' and new.buyer_company is not distinct from old.buyer_company then return new; end if;
  end if;
  if new.buyer_company is null then return new; end if;
  if jsonb_typeof(new.buyer_company) is distinct from 'object'
    or not exists(select 1 from public.stores where id=new.store_id and segment='pneus' and active)
    or jsonb_typeof(new.buyer_company->'cnpj') is distinct from 'string'
    or coalesce(new.buyer_company->>'cnpj','') !~ '^[0-9A-Z]{12}[0-9]{2}$'
    or not private.valid_cnpj(new.buyer_company->>'cnpj')
    or jsonb_typeof(new.buyer_company->'legal_name') is distinct from 'string'
    or length(trim(new.buyer_company->>'legal_name')) not between 3 and 180
    or new.buyer_company->>'legal_name' ~ '[[:cntrl:]{}]'
    or jsonb_typeof(new.buyer_company->'address') is distinct from 'string'
    or length(trim(new.buyer_company->>'address')) not between 5 and 300
    or new.buyer_company->>'address' ~ '[[:cntrl:]{}]' then
    raise exception 'invalid company buyer' using errcode = '22023';
  end if;
  new.buyer_company := jsonb_build_object('cnpj',new.buyer_company->>'cnpj',
    'legal_name',trim(new.buyer_company->>'legal_name'),'address',trim(new.buyer_company->>'address'));
  return new;
end; $$;
revoke all on function private.validate_company_buyer() from public;

create trigger applications_company_buyer before insert or update on public.applications
  for each row execute function private.validate_company_buyer();
create trigger pre_applications_company_buyer before insert on public.pre_applications
  for each row execute function private.validate_company_buyer();

create function public.review_company_application(
  p_application_id uuid, p_action text, p_reason text, p_approved_sale_amount_cents bigint,
  p_approved_entry_cents bigint, p_approved_installment_count integer, p_approved_addon_rate_bps integer,
  p_valid_until date, p_requested_documents text[]
) returns void language plpgsql security definer set search_path = '' as $$
declare v_app public.applications; v_customer public.customers; v_document uuid;
begin
  if (select auth.role()) is distinct from 'authenticated' or not (select private.operator_can('credit')) then
    raise exception 'operator access required' using errcode = '42501';
  end if;
  select * into v_app from public.applications where id=p_application_id for update;
  if not found or v_app.buyer_company is null or p_action is distinct from 'approved' then
    raise exception 'invalid company approval' using errcode = '22023';
  end if;
  select * into v_customer from public.customers where id=v_app.customer_id and store_id=v_app.store_id;
  select d.id into v_document from public.application_documents d
    where d.application_id=v_app.id and d.store_id=v_app.store_id and d.active
      and d.document_type='other_income' and d.storage_removed_at is null
      and exists(select 1 from storage.objects o where o.bucket_id='application-documents' and o.name=d.object_path)
    order by d.created_at desc, d.id limit 1;
  if v_document is null or v_customer.id is null then
    raise exception 'company authority document required' using errcode='22023';
  end if;
  update public.applications set company_rep_verification=jsonb_build_object(
    'document_id',v_document,'verified_at',now(),'verified_by',(select auth.uid()),
    'representative_name',v_customer.full_name,'representative_cpf',v_customer.cpf
  ) where id=v_app.id;
  perform public.review_application(p_application_id,p_action,p_reason,p_approved_sale_amount_cents,
    p_approved_entry_cents,p_approved_installment_count,p_approved_addon_rate_bps,p_valid_until,p_requested_documents);
  insert into public.audit_events (store_id,application_id,actor_id,event_type,details)
  values(v_app.store_id,v_app.id,(select auth.uid()),'company.representative_verified',jsonb_build_object('document_id',v_document));
end; $$;
revoke all on function public.review_company_application(uuid,text,text,bigint,bigint,integer,integer,date,text[]) from public,anon;
grant execute on function public.review_company_application(uuid,text,text,bigint,bigint,integer,integer,date,text[]) to authenticated;

create function private.snapshot_company_buyer() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_app public.applications;
begin
  if tg_op = 'UPDATE' then
    if new.buyer_company is distinct from old.buyer_company then
      raise exception 'sale company buyer cannot change' using errcode = '55000';
    end if;
    return new;
  end if;
  select * into v_app from public.applications where id=new.application_id and store_id=new.store_id;
  if v_app.buyer_company is null then
    new.buyer_company := null;
  else
    if v_app.company_rep_verification->>'representative_name' is null
      or v_app.company_rep_verification->>'representative_cpf' is null then
      raise exception 'company representative must be verified' using errcode = '42501';
    end if;
    new.buyer_company := v_app.buyer_company || jsonb_build_object(
      'representative_name',v_app.company_rep_verification->>'representative_name',
      'representative_cpf',v_app.company_rep_verification->>'representative_cpf'
    );
  end if;
  return new;
end; $$;
revoke all on function private.snapshot_company_buyer() from public;
create trigger sales_company_buyer before insert or update of buyer_company on public.sales
  for each row execute function private.snapshot_company_buyer();

alter function public.auto_approve_application(uuid) set schema private;
alter function private.auto_approve_application(uuid) rename to auto_approve_personal_application;
revoke all on function private.auto_approve_personal_application(uuid) from public,anon,authenticated,service_role;

create function public.auto_approve_application(p_application_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode='42501';
  end if;
  if exists(select 1 from public.applications where id=p_application_id and buyer_company is not null) then return 'revisao_pj'; end if;
  return private.auto_approve_personal_application(p_application_id);
end; $$;
revoke all on function public.auto_approve_application(uuid) from public,anon,authenticated;
grant execute on function public.auto_approve_application(uuid) to service_role;

create or replace function private.insert_pre_application(p_slug text, p_data jsonb, p_token_hash text, p_agent uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store public.stores;
  v_cpf text := regexp_replace(coalesce(p_data ->> 'cpf', ''), '\D', '', 'g');
  v_session uuid;
  v_id uuid;
begin
  select * into v_store from public.stores where slug = lower(p_slug) and active;
  if not found then return jsonb_build_object('error', 'store_not_found'); end if;
  if nullif(p_data -> 'buyer_company', 'null'::jsonb) is not null and v_store.segment is distinct from 'pneus' then
    return jsonb_build_object('error', 'invalid_buyer_company');
  end if;
  if not private.valid_cpf(v_cpf) then return jsonb_build_object('error', 'invalid_cpf'); end if;
  if (select count(*) from public.pre_applications where cpf = v_cpf and store_id = v_store.id and created_at > now() - interval '1 day') >= 3
    or (select count(*) from public.pre_applications where store_id = v_store.id and created_at > now() - interval '1 hour') >= 40
    or (p_agent is not null and (select count(*) from public.pre_applications where field_agent_id = p_agent and created_at > now() - interval '1 hour') >= 30) then
    return jsonb_build_object('error', 'too_many');
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;
  insert into public.upload_sessions (store_id, token_hash, created_by, expires_at)
  values (v_store.id, p_token_hash, p_agent, now() + interval '3 days') returning id into v_session;
  insert into public.pre_applications (store_id, upload_session_id, full_name, cpf, birth_date, phone, email, postal_code, address_line,
    address_number, address_complement, neighborhood, city, state, occupation, monthly_income_cents, product, amount_cents, consent_at,
    field_agent_id, source, buyer_company)
  values (v_store.id, v_session, left(trim(p_data ->> 'full_name'), 180), v_cpf, nullif(p_data ->> 'birth_date', '')::date,
    left(regexp_replace(coalesce(p_data ->> 'phone', ''), '\D', '', 'g'), 20), nullif(left(trim(p_data ->> 'email'), 254), ''),
    nullif(left(regexp_replace(coalesce(p_data ->> 'postal_code', ''), '\D', '', 'g'), 12), ''), nullif(left(trim(p_data ->> 'address_line'), 180), ''),
    nullif(left(trim(p_data ->> 'address_number'), 30), ''), nullif(left(trim(p_data ->> 'address_complement'), 100), ''),
    nullif(left(trim(p_data ->> 'neighborhood'), 100), ''), nullif(left(trim(p_data ->> 'city'), 100), ''), nullif(upper(trim(p_data ->> 'state')), ''),
    nullif(left(trim(p_data ->> 'occupation'), 120), ''), nullif(p_data ->> 'monthly_income_cents', '')::bigint,
    nullif(left(trim(p_data ->> 'product'), 200), ''), nullif(p_data ->> 'amount_cents', '')::bigint, now(),
    p_agent, case when p_agent is null then null else 'equipe_rua' end, nullif(p_data -> 'buyer_company', 'null'::jsonb))
  returning id into v_id;
  perform private.notify_store(v_store.id, 'pre_application.received', '/loja/fichas', null,
    jsonb_build_object('name', split_part(trim(p_data ->> 'full_name'), ' ', 1)));
  return jsonb_build_object('id', v_id, 'store_name', v_store.name);
end; $$;

create or replace function public.ai_review_queue(p_limit integer default 50)
returns table (id uuid, store_id uuid)
language sql stable security definer set search_path = '' as $$
  select a.id, a.store_id
  from public.applications a
  where a.status in ('submitted', 'in_review') and a.buyer_company is null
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
    or not exists (select 1 from public.applications where id = p_application_id and buyer_company is null and status in ('submitted', 'in_review')) then return false; end if;
  insert into public.application_ai_review_claims as c (application_id, worker_id, claimed_at, expires_at)
  values (p_application_id, coalesce(left(nullif(p_worker_id, ''), 120), 'cron'), now(), now() + interval '10 minutes')
  on conflict (application_id) do update set worker_id = excluded.worker_id, claimed_at = excluded.claimed_at, expires_at = excluded.expires_at
    where c.expires_at <= now() and not exists (select 1 from public.application_ai_reviews r where r.application_id = p_application_id);
  get diagnostics v_count = row_count;
  return v_count = 1;
end; $$;
revoke all on function public.claim_ai_review(uuid, text) from public, anon, authenticated;
grant execute on function public.claim_ai_review(uuid, text) to service_role;

create or replace function public.manage_application_record(p_id uuid, p_action text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v public.applications; v_id uuid := p_id;
begin
  select * into v from public.applications where id = p_id and private.crm_can_application(id) for update;
  if not found or not private.crm_can_manage(v.store_id) then raise exception 'application access denied' using errcode = '42501'; end if;
  if p_action in ('archive','restore') then
    if v.status not in ('rejected','cancelled','sale_completed') then raise exception 'only closed applications can be archived' using errcode = '55000'; end if;
    update public.applications set archived_at = case when p_action = 'archive' then coalesce(archived_at,now()) else null end where id = p_id;
  elsif p_action in ('discard','recover') then
    if (select private.current_store_id()) is distinct from v.store_id or not (select private.store_can('vender')) then raise exception 'store selling access required' using errcode = '42501'; end if;
    if v.status <> 'draft' or v.submitted_at is not null or exists (select 1 from public.application_decisions where application_id = p_id)
      or exists (select 1 from public.application_documents where application_id = p_id) or exists (select 1 from public.sales where application_id = p_id) then
      raise exception 'draft has submitted history' using errcode = '55000'; end if;
    if p_action = 'discard' and v.discarded_at is not null then return p_id; end if;
    update public.applications set discarded_at = case when p_action = 'discard' then now() else null end where id = p_id;
  elsif p_action = 'duplicate' then
    if (select private.current_store_id()) is distinct from v.store_id or not (select private.store_can('vender')) then raise exception 'store selling access required' using errcode = '42501'; end if;
    perform 1 from public.customers where id = v.customer_id and archived_at is null and private.crm_can_customer(id) for key share;
    if not found then raise exception 'restore customer first' using errcode = '55000'; end if;
    insert into public.applications (store_id, customer_id, request_key, proposed_sale_amount_cents, proposed_entry_cents,
      proposed_installment_count, proposed_installment_cents, proposed_payment_frequency, proposed_first_due_on, sale_description, created_by, consent_at, customer_waiting, buyer_company)
    values (v.store_id, v.customer_id, gen_random_uuid(), v.proposed_sale_amount_cents, v.proposed_entry_cents, v.proposed_installment_count,
      v.proposed_installment_cents, v.proposed_payment_frequency, greatest(v.proposed_first_due_on,(now() at time zone 'America/Sao_Paulo')::date),
      v.sale_description, (select auth.uid()), null, false, v.buyer_company) returning id into v_id;
  else raise exception 'invalid action' using errcode = '22023'; end if;
  insert into public.audit_events(store_id, actor_id, application_id, event_type, details)
    values (v.store_id, (select auth.uid()), p_id, 'application.' || p_action, jsonb_build_object('new_application_id',v_id));
  return v_id;
end; $$;

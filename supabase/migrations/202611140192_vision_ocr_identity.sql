-- OCR page evidence and facial comparison capture (self-hosted vision worker).
-- The selfie frames are NEVER stored: only numeric results. Tokens are single-use, expire and are bound to one proposal.

-- 1. Where each page of a document came from (native PDF text or OCR), for audit. Text itself is not kept here.
alter table public.application_statement_runs drop constraint if exists application_statement_runs_source_check;
alter table public.application_statement_runs add constraint application_statement_runs_source_check
  check (source is null or source in ('pdf_text', 'ocr', 'vision'));
alter table public.application_statement_runs add column ocr_error text check (ocr_error is null or length(ocr_error) <= 60);

create table public.application_document_pages (
  document_id uuid not null references public.application_documents(id) on delete cascade,
  page integer not null check (page between 1 and 500),
  application_id uuid not null,
  store_id uuid not null references public.stores(id),
  source text not null check (source in ('pdf_text', 'ocr')),
  engine text not null check (length(engine) <= 80),
  chars integer not null check (chars >= 0),
  confidence_bp integer check (confidence_bp is null or confidence_bp between 0 and 10000),
  text_sha256 text not null check (length(text_sha256) = 64),
  created_at timestamptz not null default now(),
  primary key (document_id, page),
  constraint document_pages_application_same_store foreign key (application_id, store_id) references public.applications(id, store_id) on delete cascade
);
create index document_pages_application_idx on public.application_document_pages (application_id);
alter table public.application_document_pages enable row level security;
revoke all on public.application_document_pages from anon, authenticated;
grant select on public.application_document_pages to authenticated;
create policy application_document_pages_operator_read on public.application_document_pages for select to authenticated using ((select private.operator_can('credit')));

-- 2. Identity capture: 'processing' while the worker compares; consent and attempts recorded; only numbers kept.
alter table public.application_identity_checks drop constraint if exists application_identity_checks_status_check;
alter table public.application_identity_checks add constraint application_identity_checks_status_check
  check (status in ('not_configured', 'pending', 'processing', 'verified', 'failed', 'inconclusive', 'expired'));
alter table public.application_identity_checks
  add column attempts integer not null default 0 check (attempts between 0 and 3),
  add column created_by uuid references auth.users(id),
  add column consent_at timestamptz;
-- One live capture per proposal: a new link replaces the previous one.
create unique index identity_checks_one_live on public.application_identity_checks (application_id) where status in ('pending', 'processing');

-- Store (owner/staff of the active unit) or credit operator issues the link. Only the hash of the token is stored.
create function public.create_identity_capture(p_application_id uuid, p_token_hash text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  v_app public.applications;
  v_expires timestamptz := now() + interval '30 minutes';
  v_store uuid := (select private.current_store_id());
begin
  select * into v_app from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if not ((select private.operator_can('credit')) or (v_store is not null and v_store = v_app.store_id and (select private.store_can('vender')))) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;
  if v_app.status not in ('submitted', 'in_review', 'needs_information') then raise exception 'application not open' using errcode = '55000'; end if;
  if not exists (select 1 from public.application_documents where application_id = p_application_id and document_type = 'identity' and active and mime_type in ('image/jpeg', 'image/png')) then
    raise exception 'identity document missing' using errcode = '55000';
  end if;
  update public.application_identity_checks set status = 'expired', finished_at = now()
  where application_id = p_application_id and status in ('pending', 'processing');
  insert into public.application_identity_checks (application_id, store_id, provider, status, token_hash, expires_at, created_by)
  values (p_application_id, v_app.store_id, 'vision-local', 'pending', p_token_hash, v_expires, (select auth.uid()));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_app.store_id, p_application_id, (select auth.uid()), 'identity.capture_created', jsonb_build_object('expires_at', v_expires));
  return v_expires;
end; $$;
revoke all on function public.create_identity_capture(uuid, text) from public, anon;
grant execute on function public.create_identity_capture(uuid, text) to authenticated;

-- Page of the customer: what is still valid, without any data of the proposal.
create function public.identity_capture_info(p_token_hash text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v public.application_identity_checks; v_store text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v from public.application_identity_checks where token_hash = p_token_hash;
  if not found then return null; end if;
  select name into v_store from public.stores where id = v.store_id;
  return jsonb_build_object('state', case when v.status = 'pending' and v.expires_at > now() then 'open' when v.status = 'processing' then 'processing' else 'closed' end,
    'expires_at', v.expires_at, 'store_name', v_store);
end; $$;
revoke all on function public.identity_capture_info(text) from public, anon, authenticated;
grant execute on function public.identity_capture_info(text) to service_role;

-- Atomic single use: only a pending, unexpired capture moves to 'processing' (at most 3 attempts), with the consent recorded.
create function public.claim_identity_capture(p_token_hash text, p_consent boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.application_identity_checks; v_doc public.application_documents;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_consent is not true then return jsonb_build_object('error', 'consent_required'); end if;
  update public.application_identity_checks set status = 'processing', attempts = attempts + 1, consent_at = now()
  where token_hash = p_token_hash and status = 'pending' and expires_at > now() and attempts < 3
  returning * into v;
  if not found then
    update public.application_identity_checks set status = 'expired', finished_at = now() where token_hash = p_token_hash and status = 'pending' and expires_at <= now();
    return jsonb_build_object('error', 'closed');
  end if;
  select * into v_doc from public.application_documents
  where application_id = v.application_id and store_id = v.store_id and document_type = 'identity' and active and mime_type in ('image/jpeg', 'image/png')
  order by created_at desc limit 1;
  if not found then
    update public.application_identity_checks set status = 'inconclusive', finished_at = now(), result = jsonb_build_object('reason', 'documento_ausente') where id = v.id;
    return jsonb_build_object('error', 'no_document');
  end if;
  return jsonb_build_object('id', v.id, 'application_id', v.application_id, 'store_id', v.store_id, 'document_id', v_doc.id, 'document_path', v_doc.object_path);
end; $$;
revoke all on function public.claim_identity_capture(text, boolean) from public, anon, authenticated;
grant execute on function public.claim_identity_capture(text, boolean) to service_role;

-- The server writes the verdict computed by the worker. The browser never reaches this function.
create function public.finish_identity_capture(p_id uuid, p_status text, p_result jsonb, p_provider_ref text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.application_identity_checks;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_status not in ('verified', 'failed', 'inconclusive') then raise exception 'invalid status' using errcode = '22023'; end if;
  update public.application_identity_checks set status = p_status, result = coalesce(p_result, '{}'::jsonb), provider_ref = p_provider_ref, finished_at = now()
  where id = p_id and status = 'processing' returning * into v;
  if not found then raise exception 'capture not processing' using errcode = '55000'; end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v.store_id, v.application_id, null, 'identity.checked', jsonb_build_object('check_id', v.id, 'status', p_status));
end; $$;
revoke all on function public.finish_identity_capture(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.finish_identity_capture(uuid, text, jsonb, text) to service_role;

-- Transient failure (worker busy/down): the same link can be tried again while it is valid and attempts remain.
create function public.release_identity_capture(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.application_identity_checks set status = case when attempts >= 3 or expires_at <= now() then 'inconclusive' else 'pending' end,
    finished_at = case when attempts >= 3 or expires_at <= now() then now() end,
    result = case when attempts >= 3 or expires_at <= now() then jsonb_build_object('reason', 'servico_indisponivel') else result end
  where id = p_id and status = 'processing';
end; $$;
revoke all on function public.release_identity_capture(uuid) from public, anon, authenticated;
grant execute on function public.release_identity_capture(uuid) to service_role;

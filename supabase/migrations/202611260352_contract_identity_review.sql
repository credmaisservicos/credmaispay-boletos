-- Private uploads for a human review on an opt-in customer contract.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('contract-identity', 'contract-identity', false, 2500000, array['image/jpeg', 'image/png']);

alter table private.contract_identity_verifications
  alter column verified_at drop not null,
  add column portal_link_id uuid references public.customer_portal_links(id),
  add column document_back_sha256 text check (document_back_sha256 ~ '^[0-9a-f]{64}$'),
  add column frame_sha256 text[],
  add column review_state text not null default 'approved' check (review_state in ('pending', 'approved', 'retry')),
  add column reviewed_at timestamptz,
  add column reviewed_by uuid references auth.users(id),
  add column review_reason text,
  add constraint contract_identity_review_state_valid check ((review_state = 'approved') = (verified_at is not null));

create index contract_identity_review_queue
  on private.contract_identity_verifications(consented_at) where review_state = 'pending';
create index contract_identity_verifications_portal_link_idx
  on private.contract_identity_verifications(portal_link_id) where portal_link_id is not null;

create function public.contract_identity_portal_state(p_token text, p_identity_challenge text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare v_contract public.sale_contracts; v_link_id uuid; v_context text; v_state text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return 'closed'; end if;
  select l.id into v_link_id
  from public.customer_portal_links l join public.sales s on s.id = l.sale_id and s.status = 'active'
  where l.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and l.revoked_at is null and l.expires_at > now();
  if not found then return 'closed'; end if;
  select sc.* into v_contract from public.sale_contracts sc join public.customer_portal_links l on l.sale_id = sc.sale_id
  where l.id = v_link_id and sc.status = 'pending';
  if not found or not v_contract.identity_required then return 'closed'; end if;

  v_context := private.contract_identity_context('portal', p_token, p_identity_challenge);
  select case
      when e.verified_at is not null and e.valid_until > now() then 'ready'
      when e.review_state = 'pending' and e.valid_until > now() then 'pending_review'
      else 'retry' end
    into v_state
  from private.contract_identity_verifications e
  join public.sales s on s.id = e.sale_id
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id and c.id = e.signer_id
  where e.sale_id = v_contract.sale_id and e.portal_link_id = v_link_id and e.context_sha256 = v_context
    and e.template_version = v_contract.template_version and e.body_sha256 = v_contract.body_sha256
    and e.consented_at >= v_contract.created_at
    and e.signer_binding = extensions.hmac(convert_to(
      case when s.buyer_company is null then c.cpf else s.buyer_company->>'representative_cpf' end, 'UTF8'
    ), e.signer_nonce, 'sha256')
  order by e.consented_at desc, e.id limit 1;
  return coalesce(v_state, 'collect');
end;
$$;
revoke all on function public.contract_identity_portal_state(text, text) from public, anon, authenticated;
grant execute on function public.contract_identity_portal_state(text, text) to service_role;

create function public.submit_contract_identity_capture(
  p_token text, p_identity_challenge text, p_id uuid, p_body_sha256 text, p_document_type text, p_document_sha256 text,
  p_document_back_sha256 text, p_frame_sha256 text[], p_consent_version integer
)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_link public.customer_portal_links; v_contract public.sale_contracts; v_sale public.sales;
  v_customer public.customers; v_context text; v_nonce bytea; v_cpf text;
  v_state text; v_hash text; v_index integer := 0;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  v_context := private.contract_identity_context('portal', p_token, p_identity_challenge);
  if v_context is null or p_id is null or p_consent_version is distinct from 1
    or p_document_type is null or p_document_type not in ('rg', 'cnh')
    or p_document_sha256 is null or p_document_sha256 !~ '^[0-9a-f]{64}$'
    or p_document_back_sha256 is not null and p_document_back_sha256 !~ '^[0-9a-f]{64}$'
    or coalesce(cardinality(p_frame_sha256), 0) <> 3 or array_position(p_frame_sha256, null) is not null
    or array_to_string(p_frame_sha256, ',') !~ '^[0-9a-f]{64}(,[0-9a-f]{64}){2}$'
    or p_document_sha256 = any(p_frame_sha256) or p_document_back_sha256 = any(p_frame_sha256)
    or (select count(distinct hash) from unnest(p_frame_sha256) as hashes(hash)) < 2
    then return 'invalid'; end if;
  select * into v_link from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');
  if not found then return 'closed'; end if;
  select * into v_sale from public.sales where id = v_link.sale_id and status = 'active' for update;
  if not found then return 'closed'; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_sale.id and status = 'pending' and identity_required for update;
  if not found then return 'closed'; end if;
  v_state := public.contract_identity_portal_state(p_token, p_identity_challenge);
  if v_state not in ('collect', 'retry') then return v_state; end if;
  if v_contract.body_sha256 is distinct from p_body_sha256 then return 'text_changed'; end if;
  if exists (select 1 from private.contract_identity_verifications
    where sale_id = v_sale.id and portal_link_id is not null and frame_sha256 && p_frame_sha256)
    then return 'duplicate'; end if;

  if not exists (select 1 from storage.objects where bucket_id = 'contract-identity' and name = p_id || '/document'
      and user_metadata->>'sha256' = p_document_sha256)
    or p_document_back_sha256 is not null and not exists (select 1 from storage.objects
      where bucket_id = 'contract-identity' and name = p_id || '/document-back' and user_metadata->>'sha256' = p_document_back_sha256)
    then return 'invalid'; end if;
  foreach v_hash in array p_frame_sha256 loop
    if not exists (select 1 from storage.objects where bucket_id = 'contract-identity' and name = p_id || '/frame-' || v_index
      and user_metadata->>'sha256' = v_hash) then return 'invalid'; end if;
    v_index := v_index + 1;
  end loop;
  select c.* into strict v_customer from public.customers c join public.applications a on a.customer_id = c.id where a.id = v_sale.application_id;
  v_cpf := case when v_sale.buyer_company is null then v_customer.cpf else v_sale.buyer_company->>'representative_cpf' end;
  if v_cpf is null or v_cpf !~ '^[0-9]{11}$' then return 'closed'; end if;
  v_nonce := extensions.gen_random_bytes(32);
  insert into private.contract_identity_verifications (id, sale_id, template_version, body_sha256, signer_id, signer_nonce, signer_binding,
    document_type, document_sha256, document_back_sha256, selfie_sha256, frame_sha256, consent_version, consented_at,
    context_sha256, portal_link_id, review_state, valid_until)
  values (p_id, v_sale.id, v_contract.template_version, v_contract.body_sha256, v_customer.id, v_nonce,
    extensions.hmac(convert_to(v_cpf, 'UTF8'), v_nonce, 'sha256'), p_document_type, p_document_sha256, p_document_back_sha256,
    p_frame_sha256[1], p_frame_sha256, p_consent_version, now(), v_context, v_link.id, 'pending', now() + interval '72 hours');
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values (v_sale.store_id, v_sale.application_id, null, 'contract.identity_submitted', jsonb_build_object('capture_id', p_id, 'sale_id', v_sale.id, 'version', v_contract.template_version));
  return 'submitted';
end;
$$;
revoke all on function public.submit_contract_identity_capture(text, text, uuid, text, text, text, text, text[], integer) from public, anon, authenticated;
grant execute on function public.submit_contract_identity_capture(text, text, uuid, text, text, text, text, text[], integer) to service_role;

create function private.active_contract_identity_reviews()
returns table(id uuid, sale_id uuid, store_id uuid, application_id uuid, signer_name text, signer_cpf text,
  document_type text, has_back boolean, consented_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.id, s.id, s.store_id, s.application_id, coalesce(s.buyer_company->>'representative_name', c.full_name),
    case when s.buyer_company is null then c.cpf else s.buyer_company->>'representative_cpf' end,
    e.document_type, e.document_back_sha256 is not null, e.consented_at
  from private.contract_identity_verifications e
  join public.customer_portal_links l on l.id = e.portal_link_id and l.sale_id = e.sale_id
  join public.sales s on s.id = e.sale_id and s.status = 'active'
  join public.sale_contracts sc on sc.sale_id = s.id and sc.status = 'pending' and sc.identity_required
    and sc.template_version = e.template_version and sc.body_sha256 = e.body_sha256
    and sc.created_at <= e.consented_at
  join public.applications a on a.id = s.application_id
  join public.customers c on c.id = a.customer_id and c.id = e.signer_id
  where e.review_state = 'pending' and e.valid_until > now()
    and l.revoked_at is null and l.expires_at > now()
    and e.signer_binding = extensions.hmac(convert_to(
      case when s.buyer_company is null then c.cpf else s.buyer_company->>'representative_cpf' end, 'UTF8'
    ), e.signer_nonce, 'sha256');
$$;
revoke all on function private.active_contract_identity_reviews() from public, anon, authenticated, service_role;

create function public.list_contract_identity_reviews()
returns table(id uuid, signer_name text, signer_cpf text, document_type text, has_back boolean, consented_at timestamptz, store_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (select private.operator_can('credit')) then raise exception 'access denied' using errcode = '42501'; end if;
  return query select r.id, r.signer_name, r.signer_cpf, r.document_type, r.has_back, r.consented_at, st.name
  from private.active_contract_identity_reviews() r join public.stores st on st.id = r.store_id
  order by r.consented_at, r.id limit 100;
end;
$$;
revoke all on function public.list_contract_identity_reviews() from public, anon, service_role;
grant execute on function public.list_contract_identity_reviews() to authenticated;

create function public.open_contract_identity_review_artifact(p_id uuid, p_artifact text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_review record;
begin
  if not (select private.operator_can('credit')) then raise exception 'access denied' using errcode = '42501'; end if;
  if p_artifact is null or p_artifact not in ('document', 'document-back', 'frame-0', 'frame-1', 'frame-2') then return null; end if;
  select * into v_review from private.active_contract_identity_reviews() where id = p_id;
  if not found or p_artifact = 'document-back' and not v_review.has_back then return null; end if;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values (v_review.store_id, v_review.application_id, (select auth.uid()), 'contract.identity_evidence_opened',
    jsonb_build_object('capture_id', p_id, 'artifact', p_artifact));
  return p_id || '/' || p_artifact;
end;
$$;
revoke all on function public.open_contract_identity_review_artifact(uuid, text) from public, anon, service_role;
grant execute on function public.open_contract_identity_review_artifact(uuid, text) to authenticated;

create function public.review_contract_identity(p_id uuid, p_decision text, p_reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_review record; v_actor uuid := (select auth.uid());
begin
  if not (select private.operator_can('credit')) then raise exception 'access denied' using errcode = '42501'; end if;
  if p_decision is null or p_decision not in ('approved', 'retry')
    or length(trim(coalesce(p_reason, ''))) not between 5 and 300 then return 'invalid'; end if;
  select * into v_review from private.active_contract_identity_reviews() where id = p_id;
  if not found then return 'closed'; end if;
  perform 1 from public.sales where id = v_review.sale_id for update;
  perform 1 from public.sale_contracts where sale_id = v_review.sale_id for update;
  select * into v_review from private.active_contract_identity_reviews() where id = p_id;
  if not found then return 'closed'; end if;
  if p_decision = 'approved' and exists (
    select 1 from unnest(array['document', 'frame-0', 'frame-1', 'frame-2']
      || case when v_review.has_back then array['document-back'] else array[]::text[] end) as files(artifact)
    where not exists (
      select 1 from public.audit_events e where e.store_id = v_review.store_id and e.application_id = v_review.application_id
        and e.actor_id = v_actor and e.event_type = 'contract.identity_evidence_opened'
        and e.details->>'capture_id' = p_id::text and e.details->>'artifact' = files.artifact
    ) or not exists (
      select 1 from storage.objects where bucket_id = 'contract-identity' and name = p_id || '/' || files.artifact
    )
  ) then return 'review_incomplete'; end if;
  update private.contract_identity_verifications set review_state = p_decision, reviewed_at = now(), reviewed_by = v_actor,
    review_reason = trim(p_reason), verified_at = case when p_decision = 'approved' then now() end
  where id = p_id and review_state = 'pending';
  if not found then return 'closed'; end if;
  insert into public.audit_events(store_id, application_id, actor_id, event_type, details)
  values (v_review.store_id, v_review.application_id, v_actor, 'contract.identity_reviewed',
    jsonb_build_object('capture_id', p_id, 'sale_id', v_review.sale_id, 'decision', p_decision));
  return p_decision;
end;
$$;
revoke all on function public.review_contract_identity(uuid, text, text) from public, anon, service_role;
grant execute on function public.review_contract_identity(uuid, text, text) to authenticated;

create or replace function public.portal_contract(p_token text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_link public.customer_portal_links; v_contract public.sale_contracts;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return null; end if;
  select * into v_link from public.customer_portal_links
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return null; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_link.sale_id and status <> 'cancelled';
  if not found then return null; end if;
  return jsonb_build_object('sale_id', v_contract.sale_id, 'status', v_contract.status, 'body', v_contract.body, 'sha256', v_contract.body_sha256,
    'accepted_at', v_contract.accepted_at, 'accepted_name', v_contract.accepted_name,
    'accepted_pdf_sha256', v_contract.accepted_pdf_sha256, 'accepted_pdf_path', v_contract.accepted_pdf_path, 'version', v_contract.template_version,
    'identity_required', v_contract.identity_required, 'cash_price_cents', (select s.cash_price_cents from public.sales s where s.id = v_contract.sale_id));
end;
$$;

create function public.contract_identity_artifacts_for_cleanup(p_limit integer)
returns setof text
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_limit is null or p_limit not between 1 and 1000 then raise exception 'invalid cleanup limit' using errcode = '22023'; end if;
  return query
    select o.name from storage.objects o
    where o.bucket_id = 'contract-identity' and (
      o.created_at <= now() - interval '72 hours'
      or exists (select 1 from private.contract_identity_verifications e
        where e.id::text = split_part(o.name, '/', 1) and e.review_state in ('approved', 'retry'))
    )
    order by o.created_at, o.name limit p_limit;
end;
$$;
revoke all on function public.contract_identity_artifacts_for_cleanup(integer) from public, anon, authenticated;
grant execute on function public.contract_identity_artifacts_for_cleanup(integer) to service_role;

notify pgrst, 'reload schema';

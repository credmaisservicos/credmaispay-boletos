-- One capture is specific to a browser holding the current portal link, or to a customer login session.
alter table private.contract_identity_verifications
  add column context_sha256 text check (context_sha256 ~ '^[0-9a-f]{64}$'),
  add column valid_until timestamptz check (valid_until > consented_at);

create function private.contract_identity_context(p_channel text, p_token text, p_challenge text default null)
returns text
language sql immutable set search_path = '' as $$
  select case
    when p_channel = 'portal' and p_token ~ '^[A-Za-z0-9_-]{43}$' and p_challenge ~ '^[A-Za-z0-9_-]{43}$'
      then encode(extensions.digest('portal:' || p_token || ':' || p_challenge, 'sha256'), 'hex')
    when p_channel = 'session' and p_token ~ '^[A-Za-z0-9_-]{43}$' and p_challenge is null
      then encode(extensions.digest('session:' || p_token, 'sha256'), 'hex')
  end;
$$;
revoke all on function private.contract_identity_context(text, text, text) from public, anon, authenticated, service_role;

create or replace function private.bind_contract_identity_verification()
returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.identity_required or new.status <> 'accepted' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'accepted' then
    new.identity_verification_id := old.identity_verification_id;
    return new;
  end if;
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'contract identity required' using errcode = 'P0I01';
  end if;

  select evidence.id into new.identity_verification_id
  from private.contract_identity_verifications evidence
  join public.sales sale on sale.id = evidence.sale_id
  join public.applications application on application.id = sale.application_id
  join public.customers signer on signer.id = application.customer_id and signer.id = evidence.signer_id
  where evidence.sale_id = new.sale_id
    and evidence.context_sha256 = current_setting('app.contract_identity_context', true)
    and (evidence.valid_until is null or evidence.valid_until > now())
    and evidence.template_version = new.template_version
    and evidence.body_sha256 = new.body_sha256
    and evidence.consented_at >= new.created_at
    and evidence.verified_at <= new.accepted_at
    and evidence.signer_binding = extensions.hmac(
      convert_to(case when sale.buyer_company is null then signer.cpf else sale.buyer_company->>'representative_cpf' end, 'UTF8'),
      evidence.signer_nonce, 'sha256'
    )
  order by evidence.verified_at desc, evidence.id
  limit 1;

  if new.identity_verification_id is null then
    raise exception 'contract identity required' using errcode = 'P0I01';
  end if;
  return new;
end;
$$;

create function public.portal_accept_contract_with_identity(
  p_token text, p_full_name text, p_sha256 text, p_accepted boolean, p_accepted_at timestamptz,
  p_pdf_sha256 text, p_pdf_path text, p_ip text, p_user_agent text, p_identity_challenge text
)
returns text language plpgsql security definer set search_path = '' as $$
declare v_sale_id uuid; v_result text; v_context text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  v_context := private.contract_identity_context('portal', p_token, p_identity_challenge);
  if v_context is null then return 'invalid_link'; end if;
  select sale_id into v_sale_id from public.customer_portal_links
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return 'invalid_link'; end if;

  -- Link reissue locks the sale before revoking a link. Follow the same order here.
  perform 1 from public.sales where id = v_sale_id and status = 'active' for update;
  if not found then return 'no_contract'; end if;
  if not exists (select 1 from public.customer_portal_links
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and sale_id = v_sale_id and revoked_at is null and expires_at > now())
    then return 'invalid_link'; end if;

  perform set_config('app.contract_identity_context', v_context, true);
  v_result := public.portal_accept_contract_with_evidence(p_token, p_full_name, p_sha256, p_accepted, p_accepted_at,
    p_pdf_sha256, p_pdf_path, p_ip, p_user_agent);
  perform set_config('app.contract_identity_context', '', true);
  return v_result;
end;
$$;
revoke all on function public.portal_accept_contract_with_identity(text, text, text, boolean, timestamptz, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.portal_accept_contract_with_identity(text, text, text, boolean, timestamptz, text, text, text, text, text) to service_role;

create or replace function public.customer_accept_contract_with_evidence(
  p_token text, p_sale_id uuid, p_full_name text, p_sha256 text, p_ip text, p_user_agent text,
  p_accepted boolean, p_accepted_at timestamptz, p_pdf_sha256 text, p_pdf_path text
)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text; v_contract public.sale_contracts; v_name text;
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if p_pdf_sha256 is null or p_pdf_sha256 !~ '^[0-9a-f]{64}$' or p_pdf_path is null or p_pdf_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' or split_part(p_pdf_path, '/', 1) <> p_sale_id::text or p_accepted_at is null or p_accepted_at not between now() - interval '5 minutes' and now() + interval '10 seconds' then return 'invalid_evidence'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'sale-contracts' and name = p_pdf_path and user_metadata->>'sha256' = p_pdf_sha256) then return 'invalid_evidence'; end if;
  v_cpf := private.customer_session_cpf(p_token);
  if v_cpf is null then return 'invalid_session'; end if;
  select sc.* into v_contract from public.sale_contracts sc
    join public.sales s on s.id = sc.sale_id join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where sc.sale_id = p_sale_id and c.cpf = v_cpf
      and (s.buyer_company is null or s.buyer_company->>'representative_cpf' = v_cpf) for update of sc;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if not private.customer_session_recent_for_contract(p_token) then return 'recent_auth_required'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select coalesce(s.buyer_company->>'representative_name', c.full_name) into v_name from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where s.id = p_sale_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) is distinct from lower(regexp_replace(trim(v_name), '\s+', ' ', 'g')) then return 'name_mismatch'; end if;
  if v_contract.identity_required then
    perform 1 from public.customer_sessions where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now() for share;
    if not found then return 'invalid_session'; end if;
    perform set_config('app.contract_identity_context', private.contract_identity_context('session', p_token), true);
  end if;
  update public.sale_contracts set status = 'accepted', accepted_at = p_accepted_at, accepted_name = left(trim(p_full_name), 180),
    accepted_ip = left(trim(coalesce(p_ip, '')), 100), accepted_user_agent = left(coalesce(p_user_agent, ''), 400),
    accepted_sha256 = v_contract.body_sha256, accepted_pdf_sha256 = p_pdf_sha256, accepted_pdf_path = p_pdf_path, accepted_channel = 'customer_session'
    where id = v_contract.id;
  if v_contract.identity_required then
    perform set_config('app.contract_identity_context', '', true);
  end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    select v_contract.store_id, s.application_id, null, 'contract.accepted',
      jsonb_build_object('sale_id', v_contract.sale_id, 'version', v_contract.template_version,
        'sha256', v_contract.body_sha256, 'pdf_sha256', p_pdf_sha256, 'channel', 'customer_session')
    from public.sales s where s.id = v_contract.sale_id;
  return 'accepted';
end;
$$;

notify pgrst, 'reload schema';

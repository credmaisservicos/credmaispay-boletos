CREATE OR REPLACE FUNCTION public.customer_accept_contract_with_evidence(p_token text, p_sale_id uuid, p_full_name text, p_sha256 text, p_ip text, p_user_agent text, p_accepted boolean, p_accepted_at timestamp with time zone, p_pdf_sha256 text, p_pdf_path text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
$_$;

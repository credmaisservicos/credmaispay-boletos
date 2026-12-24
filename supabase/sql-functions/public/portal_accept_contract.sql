CREATE OR REPLACE FUNCTION public.portal_accept_contract(p_token text, p_full_name text, p_sha256 text) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_link public.customer_portal_links;
  v_contract public.sale_contracts;
  v_customer text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return 'invalid_link'; end if;
  select * into v_link from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return 'invalid_link'; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_link.sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  -- The customer confirms the exact text shown.
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_customer from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where s.id = v_link.sale_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then
    return 'name_mismatch';
  end if;
  v_ip := coalesce(v_headers ->> 'cf-connecting-ip', split_part(v_headers ->> 'x-forwarded-for', ',', 1), v_headers ->> 'x-real-ip');
  update public.sale_contracts
  set status = 'accepted', accepted_at = now(), accepted_name = left(trim(p_full_name), 180),
      accepted_ip = left(trim(v_ip), 100), accepted_user_agent = left(v_headers ->> 'user-agent', 400), accepted_sha256 = v_contract.body_sha256
  where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  select v_contract.store_id, s.application_id, null, 'contract.accepted',
    jsonb_build_object('sale_id', v_contract.sale_id, 'version', v_contract.template_version, 'sha256', v_contract.body_sha256, 'ip', left(trim(v_ip), 100))
  from public.sales s where s.id = v_contract.sale_id;
  return 'accepted';
end;
$_$;

CREATE OR REPLACE FUNCTION public.portal_accept_contract(p_token text, p_full_name text, p_sha256 text, p_accepted boolean) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_link public.customer_portal_links;
  v_contract public.sale_contracts;
  v_customer text;
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}');
  v_ip text;
begin
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return 'invalid_link'; end if;
  select * into v_link from public.customer_portal_links
  where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return 'invalid_link'; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_link.sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_customer from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where s.id = v_link.sale_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then
    return 'name_mismatch';
  end if;
  v_ip := coalesce(v_headers ->> 'cf-connecting-ip', split_part(v_headers ->> 'x-forwarded-for', ',', 1), v_headers ->> 'x-real-ip');
  update public.sale_contracts
  set status = 'accepted', accepted_at = now(), accepted_name = left(trim(p_full_name), 180),
      accepted_ip = left(trim(v_ip), 100), accepted_user_agent = left(v_headers ->> 'user-agent', 400), accepted_sha256 = v_contract.body_sha256
  where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  select v_contract.store_id, s.application_id, null, 'contract.accepted',
    jsonb_build_object('sale_id', v_contract.sale_id, 'version', v_contract.template_version, 'sha256', v_contract.body_sha256, 'ip', left(trim(v_ip), 100))
  from public.sales s where s.id = v_contract.sale_id;
  return 'accepted';
end;
$_$;

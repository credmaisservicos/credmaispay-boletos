-- Preserve the exact accepted PDF in a private bucket and its digest separately from the text digest.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('sale-contracts', 'sale-contracts', false, 524288, array['application/pdf'])
on conflict (id) do update set name = excluded.name, public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.sale_contracts
  add column accepted_pdf_sha256 text check (accepted_pdf_sha256 ~ '^[0-9a-f]{64}$'),
  add column accepted_pdf_path text check (accepted_pdf_path is null or accepted_pdf_path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'),
  add column accepted_channel text check (accepted_channel in ('portal_link', 'customer_session', 'counter_verified')),
  add constraint sale_contracts_pdf_evidence_pair check (
    (accepted_pdf_sha256 is null and accepted_pdf_path is null and accepted_channel is null)
    or (status = 'accepted' and accepted_pdf_sha256 is not null and accepted_pdf_path is not null and accepted_channel is not null)
  );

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
    'accepted_pdf_sha256', v_contract.accepted_pdf_sha256, 'accepted_pdf_path', v_contract.accepted_pdf_path, 'version', v_contract.template_version);
end;
$$;

create or replace function public.customer_contract(p_token text, p_sale_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_cpf text := private.customer_session_cpf(p_token); v_contract public.sale_contracts;
begin
  if v_cpf is null then return null; end if;
  select sc.* into v_contract from public.sale_contracts sc
    join public.sales s on s.id = sc.sale_id
    join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id
    where sc.sale_id = p_sale_id and c.cpf = v_cpf and sc.status <> 'cancelled';
  if not found then return null; end if;
  return jsonb_build_object('body', v_contract.body, 'sha256', v_contract.body_sha256,
    'version', v_contract.template_version, 'status', v_contract.status, 'accepted_at', v_contract.accepted_at,
    'accepted_name', v_contract.accepted_name, 'accepted_pdf_sha256', v_contract.accepted_pdf_sha256,
    'accepted_pdf_path', v_contract.accepted_pdf_path);
end;
$$;

revoke all on function public.portal_accept_contract(text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.portal_accept_contract(text, text, text, boolean) from public, anon, authenticated, service_role;
revoke all on function public.customer_accept_contract(text, uuid, text, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.store_counter_accept_contract(uuid, text, text) from public, anon, authenticated, service_role;
revoke all on function public.store_counter_accept_contract(uuid, text, text, boolean) from public, anon, authenticated, service_role;

create function public.portal_accept_contract_with_evidence(
  p_token text, p_full_name text, p_sha256 text, p_accepted boolean, p_accepted_at timestamptz,
  p_pdf_sha256 text, p_pdf_path text, p_ip text, p_user_agent text
)
returns text language plpgsql security definer set search_path = '' as $$
declare v_link public.customer_portal_links; v_contract public.sale_contracts; v_customer text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if p_pdf_sha256 is null or p_pdf_sha256 !~ '^[0-9a-f]{64}$' or p_pdf_path is null or p_pdf_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' or p_accepted_at is null or p_accepted_at not between now() - interval '5 minutes' and now() + interval '10 seconds' then return 'invalid_evidence'; end if;
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then return 'invalid_link'; end if;
  select * into v_link from public.customer_portal_links
    where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') and revoked_at is null and expires_at > now();
  if not found then return 'invalid_link'; end if;
  if split_part(p_pdf_path, '/', 1) <> v_link.sale_id::text then return 'invalid_evidence'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'sale-contracts' and name = p_pdf_path and user_metadata->>'sha256' = p_pdf_sha256) then return 'invalid_evidence'; end if;
  select * into v_contract from public.sale_contracts where sale_id = v_link.sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_customer from public.sales s
    join public.applications a on a.id = s.application_id join public.customers c on c.id = a.customer_id
    where s.id = v_link.sale_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then return 'name_mismatch'; end if;
  update public.sale_contracts set status = 'accepted', accepted_at = p_accepted_at,
    accepted_name = left(trim(p_full_name), 180), accepted_ip = left(trim(coalesce(p_ip, '')), 100),
    accepted_user_agent = left(coalesce(p_user_agent, ''), 400), accepted_sha256 = v_contract.body_sha256,
    accepted_pdf_sha256 = p_pdf_sha256, accepted_pdf_path = p_pdf_path, accepted_channel = 'portal_link'
    where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    select v_contract.store_id, s.application_id, null, 'contract.accepted',
      jsonb_build_object('sale_id', v_contract.sale_id, 'version', v_contract.template_version,
        'sha256', v_contract.body_sha256, 'pdf_sha256', p_pdf_sha256, 'ip', left(trim(coalesce(p_ip, '')), 100), 'channel', 'portal_link')
    from public.sales s where s.id = v_contract.sale_id;
  return 'accepted';
end;
$$;
revoke all on function public.portal_accept_contract_with_evidence(text, text, text, boolean, timestamptz, text, text, text, text) from public, anon, authenticated;
grant execute on function public.portal_accept_contract_with_evidence(text, text, text, boolean, timestamptz, text, text, text, text) to service_role;

create function public.customer_accept_contract_with_evidence(
  p_token text, p_sale_id uuid, p_full_name text, p_sha256 text, p_ip text, p_user_agent text,
  p_accepted boolean, p_accepted_at timestamptz, p_pdf_sha256 text, p_pdf_path text
)
returns text language plpgsql security definer set search_path = '' as $$
declare v_cpf text; v_contract public.sale_contracts; v_name text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if p_pdf_sha256 is null or p_pdf_sha256 !~ '^[0-9a-f]{64}$' or p_pdf_path is null or p_pdf_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' or split_part(p_pdf_path, '/', 1) <> p_sale_id::text or p_accepted_at is null or p_accepted_at not between now() - interval '5 minutes' and now() + interval '10 seconds' then return 'invalid_evidence'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'sale-contracts' and name = p_pdf_path and user_metadata->>'sha256' = p_pdf_sha256) then return 'invalid_evidence'; end if;
  v_cpf := private.customer_session_cpf(p_token);
  if v_cpf is null then return 'invalid_session'; end if;
  select sc.* into v_contract from public.sale_contracts sc
    join public.sales s on s.id = sc.sale_id join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where sc.sale_id = p_sale_id and c.cpf = v_cpf for update of sc;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_name from public.sales s join public.applications a on a.id = s.application_id
    join public.customers c on c.id = a.customer_id where s.id = p_sale_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_name), '\s+', ' ', 'g')) then return 'name_mismatch'; end if;
  update public.sale_contracts set status = 'accepted', accepted_at = p_accepted_at, accepted_name = left(trim(p_full_name), 180),
    accepted_ip = left(trim(coalesce(p_ip, '')), 100), accepted_user_agent = left(coalesce(p_user_agent, ''), 400),
    accepted_sha256 = v_contract.body_sha256, accepted_pdf_sha256 = p_pdf_sha256, accepted_pdf_path = p_pdf_path, accepted_channel = 'customer_session'
    where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    select v_contract.store_id, s.application_id, null, 'contract.accepted',
      jsonb_build_object('sale_id', v_contract.sale_id, 'version', v_contract.template_version,
        'sha256', v_contract.body_sha256, 'pdf_sha256', p_pdf_sha256, 'channel', 'customer_session')
    from public.sales s where s.id = v_contract.sale_id;
  return 'accepted';
end;
$$;
revoke all on function public.customer_accept_contract_with_evidence(text, uuid, text, text, text, text, boolean, timestamptz, text, text) from public, anon, authenticated;
grant execute on function public.customer_accept_contract_with_evidence(text, uuid, text, text, text, text, boolean, timestamptz, text, text) to service_role;

create function public.store_counter_accept_contract_with_evidence(
  p_sale_id uuid, p_full_name text, p_sha256 text, p_accepted boolean, p_accepted_at timestamptz,
  p_pdf_sha256 text, p_pdf_path text, p_ip text, p_user_agent text
)
returns text language plpgsql security definer set search_path = '' as $$
declare v_store uuid := (select private.current_store_id()); v_sale public.sales; v_contract public.sale_contracts; v_customer text;
begin
  if p_accepted is distinct from true then return 'consent_required'; end if;
  if p_pdf_sha256 is null or p_pdf_sha256 !~ '^[0-9a-f]{64}$' or p_pdf_path is null or p_pdf_path !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' or split_part(p_pdf_path, '/', 1) <> p_sale_id::text or p_accepted_at is null or p_accepted_at not between now() - interval '5 minutes' and now() + interval '10 seconds' then return 'invalid_evidence'; end if;
  if not exists (select 1 from storage.objects where bucket_id = 'sale-contracts' and name = p_pdf_path and user_metadata->>'sha256' = p_pdf_sha256) then return 'invalid_evidence'; end if;
  if v_store is null then raise exception 'store access required' using errcode = '42501'; end if;
  if not (select private.store_can('vender')) then raise exception 'sales capability required' using errcode = '42501'; end if;
  select * into v_sale from public.sales where id = p_sale_id and store_id = v_store;
  if not found then return 'not_found'; end if;
  if not (select private.store_sees_all()) and not exists (
    select 1 from public.applications a where a.id = v_sale.application_id and a.created_by = (select auth.uid())
  ) then return 'not_found'; end if;
  if not exists (select 1 from public.customer_verifications v where v.application_id = v_sale.application_id and v.verified_at > now() - interval '24 hours') then return 'not_verified'; end if;
  select * into v_contract from public.sale_contracts where sale_id = p_sale_id for update;
  if not found or v_contract.status = 'cancelled' then return 'no_contract'; end if;
  if v_contract.status = 'accepted' then return 'already_accepted'; end if;
  if p_sha256 is distinct from v_contract.body_sha256 then return 'text_changed'; end if;
  select c.full_name into v_customer from public.applications a join public.customers c on c.id = a.customer_id where a.id = v_sale.application_id;
  if lower(regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g')) <> lower(regexp_replace(trim(v_customer), '\s+', ' ', 'g')) then return 'name_mismatch'; end if;
  update public.sale_contracts set status = 'accepted', accepted_at = p_accepted_at,
    accepted_name = left(trim(p_full_name), 180), accepted_ip = left(trim(coalesce(p_ip, '')), 100),
    accepted_user_agent = left('balcao da loja · ' || coalesce(p_user_agent, ''), 400),
    accepted_sha256 = v_contract.body_sha256, accepted_pdf_sha256 = p_pdf_sha256, accepted_pdf_path = p_pdf_path, accepted_channel = 'counter_verified'
    where id = v_contract.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
    values (v_store, v_sale.application_id, (select auth.uid()), 'contract.accepted',
      jsonb_build_object('sale_id', p_sale_id, 'version', v_contract.template_version,
        'sha256', v_contract.body_sha256, 'pdf_sha256', p_pdf_sha256, 'ip', left(trim(coalesce(p_ip, '')), 100), 'channel', 'counter_verified'));
  return 'accepted';
end;
$$;
revoke all on function public.store_counter_accept_contract_with_evidence(uuid, text, text, boolean, timestamptz, text, text, text, text) from public, anon, authenticated;
grant execute on function public.store_counter_accept_contract_with_evidence(uuid, text, text, boolean, timestamptz, text, text, text, text) to authenticated;

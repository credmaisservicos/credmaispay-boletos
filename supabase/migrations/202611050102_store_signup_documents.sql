-- Private CNPJ card uploads for public and invited store registrations.
-- The public signup RPC is now server-only so callers cannot choose arbitrary IP hashes.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-registration-documents', 'store-registration-documents', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do nothing;

alter table public.audit_events alter column store_id drop not null;

create or replace function private.valid_store_signup_identity(p_data jsonb)
returns boolean language plpgsql immutable set search_path = '' as $$
declare
  v_type text := coalesce(p_data ->> 'person_type', 'pj');
  v_cnpj text := nullif(upper(regexp_replace(coalesce(p_data ->> 'cnpj', ''), '[^0-9A-Za-z]', '', 'g')), '');
  v_owner text := nullif(regexp_replace(coalesce(p_data ->> 'owner_cpf', ''), '\D', '', 'g'), '');
  v_responsible text := nullif(regexp_replace(coalesce(p_data ->> 'responsible_cpf', ''), '\D', '', 'g'), '');
begin
  if v_type = 'pj' then
    return v_cnpj is not null and private.valid_cnpj(v_cnpj)
      and v_responsible is not null and private.valid_cpf(v_responsible);
  elsif v_type = 'pf' then
    return v_owner is not null and private.valid_cpf(v_owner)
      and (v_responsible is null or private.valid_cpf(v_responsible));
  end if;
  return false;
end; $$;
revoke all on function private.valid_store_signup_identity(jsonb) from public, anon, authenticated;

create or replace function public.submit_store_signup(p_token text, p_data jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_invite public.store_signup_invites; v_id uuid; v_document_path text := coalesce(p_data ->> 'cnpj_card_object_path', '');
begin
  select * into v_invite from public.store_signup_invites where token_hash = private.signup_token_hash(p_token) for update;
  if not found or v_invite.used_at is not null or v_invite.revoked_at is not null or v_invite.expires_at <= now() then
    raise exception 'invite not available' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
    or length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120
    or coalesce(p_data ->> 'responsible_email', '') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid data' using errcode = '22023';
  end if;
  if not private.valid_store_signup_identity(p_data) then raise exception 'invalid identity' using errcode = '22023'; end if;
  if coalesce(p_data ->> 'person_type', 'pj') = 'pj' and (
    v_document_path !~ '^signup/[0-9a-f-]{36}\.(jpg|png|pdf)$'
    or not exists (select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = v_document_path)
  ) then
    raise exception 'cnpj card required' using errcode = '22023';
  end if;
  update public.store_signup_invites set used_at = now() where id = v_invite.id;
  insert into public.store_signup_requests (invite_id, data) values (v_invite.id, p_data) returning id into v_id;
  insert into public.audit_events (event_type, details)
  values ('store.signup_submitted', jsonb_build_object('request_id', v_id, 'name', p_data ->> 'name'));
  perform private.notify_operator_admins(null, null, null, 'store.signup_submitted', '/operador/lojas/cadastros',
    jsonb_build_object('name', p_data ->> 'name'));
  return v_id;
end; $$;

create or replace function public.submit_store_signup_public(p_data jsonb, p_ip_hash text)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_document text; v_document_path text := coalesce(p_data ->> 'cnpj_card_object_path', '');
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if coalesce(p_ip_hash, '') !~ '^[0-9a-f]{64}$' then raise exception 'invalid request' using errcode = '22023'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
    or length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120
    or coalesce(p_data ->> 'responsible_email', '') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'invalid data' using errcode = '22023';
  end if;
  if not private.valid_store_signup_identity(p_data) then raise exception 'invalid identity' using errcode = '22023'; end if;
  -- Serialize concurrent site signups so the limits below hold.
  perform pg_advisory_xact_lock(hashtext('store_signup_site'));
  if (select count(*) from public.store_signup_requests
      where origin = 'site' and ip_hash = p_ip_hash and submitted_at > now() - interval '1 day') >= 3
    or (select count(*) from public.store_signup_requests
      where origin = 'site' and submitted_at > now() - interval '1 hour') >= 30 then
    raise exception 'too many signups' using errcode = '22023';
  end if;
  v_document := nullif(coalesce(nullif(p_data ->> 'cnpj', ''), nullif(p_data ->> 'owner_cpf', '')), '');
  if v_document is not null and exists (
      select 1 from public.store_signup_requests r
      where r.status in ('pending', 'approved')
        and coalesce(nullif(r.data ->> 'cnpj', ''), nullif(r.data ->> 'owner_cpf', '')) = v_document) then
    raise exception 'already submitted' using errcode = '22023';
  end if;
  if coalesce(p_data ->> 'person_type', 'pj') = 'pj' and (
    v_document_path !~ '^signup/[0-9a-f-]{36}\.(jpg|png|pdf)$'
    or not exists (select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = v_document_path)
  ) then
    raise exception 'cnpj card required' using errcode = '22023';
  end if;
  insert into public.store_signup_requests (invite_id, data, origin, ip_hash) values (null, p_data, 'site', p_ip_hash) returning id into v_id;
  insert into public.audit_events (event_type, details)
  values ('store.signup_submitted', jsonb_build_object('request_id', v_id, 'name', p_data ->> 'name', 'origin', 'site'));
  perform private.notify_operator_admins(null, null, null, 'store.signup_submitted', '/operador/lojas/cadastros',
    jsonb_build_object('name', p_data ->> 'name', 'origin', 'site'));
  return v_id;
end; $$;

revoke all on function public.submit_store_signup_public(jsonb, text) from public, anon, authenticated;
grant execute on function public.submit_store_signup_public(jsonb, text) to service_role;

create function public.audit_store_signup_document_access(p_request_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_path text;
begin
  if not (select private.operator_can('admin')) then raise exception 'operator access required' using errcode = '42501'; end if;
  select data ->> 'cnpj_card_object_path' into v_path
  from public.store_signup_requests where id = p_request_id and status in ('pending', 'approved');
  if v_path is null or not exists (
    select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = v_path
  ) then raise exception 'document not found' using errcode = 'P0002'; end if;
  insert into public.audit_events (actor_id, event_type, details)
  values ((select auth.uid()), 'store.signup_cnpj_document_view', jsonb_build_object('request_id', p_request_id));
  return v_path;
end; $$;
revoke all on function public.audit_store_signup_document_access(uuid) from public, anon;
grant execute on function public.audit_store_signup_document_access(uuid) to authenticated;

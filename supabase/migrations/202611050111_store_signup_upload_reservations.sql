-- Reserve public signup capacity before sending a private CNPJ card to Storage.
-- Keep failed and ambiguous uploads tracked until the health cron removes the orphan.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-registration-documents', 'store-registration-documents', false, 5242880, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update
set name = excluded.name, public = false, file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table public.store_signup_document_uploads (
  id uuid primary key default gen_random_uuid(),
  object_path text unique check (object_path is null or object_path ~ '^signup/[0-9a-f-]{36}[.](jpg|png|pdf)$'),
  ip_hash text check (ip_hash is null or ip_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  cleanup_claimed_at timestamptz,
  cleanup_attempts integer not null default 0 check (cleanup_attempts >= 0),
  constraint store_signup_upload_has_purpose check (object_path is not null or ip_hash is not null)
);

alter table public.store_signup_document_uploads enable row level security;
revoke all on public.store_signup_document_uploads from public, anon, authenticated;

create function public.reserve_store_signup_document_upload(
  p_object_path text,
  p_ip_hash text default null,
  p_data jsonb default null
)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid;
  v_type text := coalesce(p_data ->> 'person_type', 'pj');
  v_document text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_object_path is not null and p_object_path !~ '^signup/[0-9a-f-]{36}[.](jpg|png|pdf)$' then
    raise exception 'invalid request' using errcode = '22023';
  end if;
  if p_ip_hash is not null then
    if p_ip_hash !~ '^[0-9a-f]{64}$'
      or jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
      or length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120
      or coalesce(p_data ->> 'responsible_email', '') !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
      or not private.valid_store_signup_identity(p_data) then
      raise exception 'invalid data' using errcode = '22023';
    end if;
    if (v_type = 'pj' and p_object_path is null) or (v_type = 'pf' and p_object_path is not null) then
      raise exception 'cnpj card required' using errcode = '22023';
    end if;

    -- Counts both completed submissions and reservations, so concurrent uploads cannot bypass quota.
    perform pg_advisory_xact_lock(hashtext('store_signup_site'));
    if (select count(*) from public.store_signup_requests
        where origin = 'site' and ip_hash = p_ip_hash and submitted_at > now() - interval '1 day')
        + (select count(*) from public.store_signup_document_uploads
           where ip_hash = p_ip_hash and created_at > now() - interval '1 day') >= 3
      or (select count(*) from public.store_signup_requests
          where origin = 'site' and submitted_at > now() - interval '1 hour')
        + (select count(*) from public.store_signup_document_uploads
           where ip_hash is not null and created_at > now() - interval '1 hour') >= 30 then
      raise exception 'too many signups' using errcode = '22023';
    end if;
    v_document := coalesce(nullif(p_data ->> 'cnpj', ''), nullif(p_data ->> 'owner_cpf', ''));
    if v_document is not null and exists (
      select 1 from public.store_signup_requests r
      where r.status in ('pending', 'approved')
        and coalesce(nullif(r.data ->> 'cnpj', ''), nullif(r.data ->> 'owner_cpf', '')) = v_document
    ) then
      raise exception 'already submitted' using errcode = '22023';
    end if;
  elsif p_object_path is null or p_data is not null then
    raise exception 'invalid request' using errcode = '22023';
  end if;

  if p_object_path is not null and exists (
    select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = p_object_path
  ) then
    raise exception 'document path already exists' using errcode = '22023';
  end if;
  insert into public.store_signup_document_uploads (object_path, ip_hash)
  values (p_object_path, p_ip_hash)
  returning id into v_id;
  return v_id;
end; $$;

create or replace function public.submit_store_signup(p_token text, p_data jsonb)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_invite public.store_signup_invites;
  v_id uuid;
  v_upload_id uuid;
  v_document_path text := coalesce(p_data ->> 'cnpj_card_object_path', '');
begin
  select * into v_invite from public.store_signup_invites
  where token_hash = private.signup_token_hash(p_token) for update;
  if not found or v_invite.used_at is not null or v_invite.revoked_at is not null or v_invite.expires_at <= now() then
    raise exception 'invite not available' using errcode = '22023';
  end if;
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
    or length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120
    or coalesce(p_data ->> 'responsible_email', '') !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'invalid data' using errcode = '22023';
  end if;
  if not private.valid_store_signup_identity(p_data) then raise exception 'invalid identity' using errcode = '22023'; end if;
  if coalesce(p_data ->> 'person_type', 'pj') = 'pj' then
    if v_document_path !~ '^signup/[0-9a-f-]{36}[.](jpg|png|pdf)$'
      or not exists (select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = v_document_path) then
      raise exception 'cnpj card required' using errcode = '22023';
    end if;
    select id into v_upload_id from public.store_signup_document_uploads
    where object_path = v_document_path and ip_hash is null and cleanup_claimed_at is null
      and created_at > now() - interval '1 hour'
    for update;
    if v_upload_id is null then raise exception 'cnpj card required' using errcode = '22023'; end if;
  end if;
  update public.store_signup_invites set used_at = now() where id = v_invite.id;
  insert into public.store_signup_requests (invite_id, data) values (v_invite.id, p_data) returning id into v_id;
  delete from public.store_signup_document_uploads where id = v_upload_id;
  insert into public.audit_events (event_type, details)
  values ('store.signup_submitted', jsonb_build_object('request_id', v_id, 'name', p_data ->> 'name'));
  perform private.notify_operator_admins(null, null, null, 'store.signup_submitted', '/operador/lojas/cadastros',
    jsonb_build_object('name', p_data ->> 'name'));
  return v_id;
end; $$;

drop function if exists public.submit_store_signup_public(jsonb, text);
create function public.submit_store_signup_public(p_data jsonb, p_reservation_id uuid)
returns uuid language plpgsql volatile security definer set search_path = '' as $$
declare
  v_id uuid;
  v_reservation public.store_signup_document_uploads;
  v_document text;
  v_document_path text := coalesce(p_data ->> 'cnpj_card_object_path', '');
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or length(p_data::text) > 20000
    or length(trim(coalesce(p_data ->> 'name', ''))) not between 2 and 120
    or coalesce(p_data ->> 'responsible_email', '') !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then
    raise exception 'invalid data' using errcode = '22023';
  end if;
  if not private.valid_store_signup_identity(p_data) then raise exception 'invalid identity' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('store_signup_site'));
  select * into v_reservation from public.store_signup_document_uploads
  where id = p_reservation_id and ip_hash is not null and cleanup_claimed_at is null
    and created_at > now() - interval '1 hour'
  for update;
  if not found then raise exception 'signup reservation expired' using errcode = '22023'; end if;
  if v_reservation.object_path is distinct from nullif(v_document_path, '') then
    raise exception 'invalid document reservation' using errcode = '22023';
  end if;
  v_document := coalesce(nullif(p_data ->> 'cnpj', ''), nullif(p_data ->> 'owner_cpf', ''));
  if v_document is not null and exists (
      select 1 from public.store_signup_requests r
      where r.status in ('pending', 'approved')
        and coalesce(nullif(r.data ->> 'cnpj', ''), nullif(r.data ->> 'owner_cpf', '')) = v_document) then
    raise exception 'already submitted' using errcode = '22023';
  end if;
  if coalesce(p_data ->> 'person_type', 'pj') = 'pj' and (
    v_document_path !~ '^signup/[0-9a-f-]{36}[.](jpg|png|pdf)$'
    or not exists (select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = v_document_path)
  ) then
    raise exception 'cnpj card required' using errcode = '22023';
  end if;
  insert into public.store_signup_requests (invite_id, data, origin, ip_hash)
  values (null, p_data, 'site', v_reservation.ip_hash) returning id into v_id;
  delete from public.store_signup_document_uploads where id = v_reservation.id;
  insert into public.audit_events (event_type, details)
  values ('store.signup_submitted', jsonb_build_object('request_id', v_id, 'name', p_data ->> 'name', 'origin', 'site'));
  perform private.notify_operator_admins(null, null, null, 'store.signup_submitted', '/operador/lojas/cadastros',
    jsonb_build_object('name', p_data ->> 'name', 'origin', 'site'));
  return v_id;
end; $$;

create function public.claim_expired_store_signup_document_uploads(p_limit integer default 25)
returns table(upload_id uuid, object_path text)
language plpgsql volatile security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return query
  with picked as (
    select u.id from public.store_signup_document_uploads u
    where u.created_at <= now() - interval '1 hour'
      and (u.cleanup_claimed_at is null or u.cleanup_claimed_at < now() - interval '30 minutes')
    order by u.created_at
    for update skip locked
    limit least(greatest(coalesce(p_limit, 25), 1), 100)
  ), claimed as (
    update public.store_signup_document_uploads u
    set cleanup_claimed_at = now(), cleanup_attempts = u.cleanup_attempts + 1
    from picked p where u.id = p.id
    returning u.id, u.object_path
  )
  select c.id, c.object_path from claimed c;
end; $$;

create function public.finish_store_signup_document_upload_cleanup(p_upload_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_upload public.store_signup_document_uploads;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_upload from public.store_signup_document_uploads where id = p_upload_id for update;
  if not found then return; end if;
  if v_upload.cleanup_claimed_at is null then raise exception 'upload cleanup was not claimed' using errcode = '22023'; end if;
  if v_upload.object_path is not null and exists (
    select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = v_upload.object_path
  ) then raise exception 'document still exists in storage' using errcode = '22023'; end if;
  insert into public.audit_events (event_type, details)
  values (case when v_upload.object_path is null then 'store.signup_upload_reservation_expired' else 'store.signup_cnpj_orphan_deleted' end,
    jsonb_build_object('object_path', v_upload.object_path, 'attempts', v_upload.cleanup_attempts));
  delete from public.store_signup_document_uploads where id = v_upload.id;
end; $$;

create function public.release_store_signup_document_upload(p_upload_id uuid)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare v_upload public.store_signup_document_uploads;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v_upload from public.store_signup_document_uploads where id = p_upload_id for update;
  if not found then return; end if;
  if v_upload.object_path is not null and exists (
    select 1 from storage.objects where bucket_id = 'store-registration-documents' and name = v_upload.object_path
  ) then raise exception 'document still exists in storage' using errcode = '22023'; end if;
  delete from public.store_signup_document_uploads where id = v_upload.id;
end; $$;

revoke all on function public.reserve_store_signup_document_upload(text, text, jsonb),
  public.submit_store_signup_public(jsonb, uuid),
  public.claim_expired_store_signup_document_uploads(integer),
  public.finish_store_signup_document_upload_cleanup(uuid),
  public.release_store_signup_document_upload(uuid) from public, anon, authenticated;
revoke all on function public.submit_store_signup(text, jsonb) from public;
grant execute on function public.reserve_store_signup_document_upload(text, text, jsonb),
  public.submit_store_signup_public(jsonb, uuid),
  public.claim_expired_store_signup_document_uploads(integer),
  public.finish_store_signup_document_upload_cleanup(uuid),
  public.release_store_signup_document_upload(uuid) to service_role;
grant execute on function public.submit_store_signup(text, jsonb) to anon, authenticated;

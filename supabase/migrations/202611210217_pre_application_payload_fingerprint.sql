-- Bind public and field ficha retries to the exact normalized payload that was first committed.
alter table public.upload_sessions add column if not exists submission_fingerprint text;

create or replace function public.submit_pre_application(p_slug text, p_data jsonb, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_store public.stores;
  v_existing_id uuid;
  v_existing_store uuid;
  v_expires_at timestamptz;
  v_existing_fingerprint text;
  v_fingerprint text;
  v_result jsonb;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'invalid submission' using errcode = '22023';
  end if;
  v_fingerprint := encode(extensions.digest(convert_to(p_data::text, 'UTF8'), 'sha256'), 'hex');
  select * into v_store from public.stores where slug = lower(p_slug) and active;
  if not found then return jsonb_build_object('error', 'store_not_found'); end if;

  perform pg_advisory_xact_lock(hashtextextended(p_token_hash, 0));
  select pa.id, pa.store_id, us.expires_at, us.submission_fingerprint
    into v_existing_id, v_existing_store, v_expires_at, v_existing_fingerprint
    from public.upload_sessions us
    join public.pre_applications pa on pa.upload_session_id = us.id
    where us.token_hash = p_token_hash;
  if found then
    if v_existing_store <> v_store.id then return jsonb_build_object('error', 'submission_conflict'); end if;
    if v_expires_at <= now() then return jsonb_build_object('error', 'submission_expired'); end if;
    if v_existing_fingerprint is not null and v_existing_fingerprint is distinct from v_fingerprint then return jsonb_build_object('error', 'submission_conflict'); end if;
    return jsonb_build_object('id', v_existing_id, 'store_name', v_store.name);
  end if;

  v_result := private.insert_pre_application(p_slug, p_data, p_token_hash, null);
  if v_result ? 'id' then
    update public.upload_sessions us set submission_fingerprint = v_fingerprint
      where us.token_hash = p_token_hash and exists (
        select 1 from public.pre_applications pa where pa.upload_session_id = us.id and pa.id = (v_result ->> 'id')::uuid
      );
  end if;
  return v_result;
end;
$$;
revoke all on function public.submit_pre_application(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.submit_pre_application(text, jsonb, text) to service_role;

create or replace function public.submit_field_pre_application(p_slug text, p_data jsonb, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_agent uuid := (select private.current_field_agent());
  v_store public.stores;
  v_existing_id uuid;
  v_existing_store uuid;
  v_existing_agent uuid;
  v_expires_at timestamptz;
  v_existing_fingerprint text;
  v_fingerprint text;
  v_result jsonb;
begin
  if v_agent is null then raise exception 'field agent required' using errcode = '42501'; end if;
  if coalesce((p_data ->> 'consent')::boolean, false) is not true then raise exception 'consent required' using errcode = '22023'; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or p_data is null or jsonb_typeof(p_data) <> 'object' then
    raise exception 'invalid submission' using errcode = '22023';
  end if;
  v_fingerprint := encode(extensions.digest(convert_to(p_data::text, 'UTF8'), 'sha256'), 'hex');
  select * into v_store from public.stores where slug = lower(p_slug) and active;
  if not found then return jsonb_build_object('error', 'store_not_found'); end if;

  perform pg_advisory_xact_lock(hashtextextended(p_token_hash, 0));
  select pa.id, pa.store_id, us.created_by, us.expires_at, us.submission_fingerprint
    into v_existing_id, v_existing_store, v_existing_agent, v_expires_at, v_existing_fingerprint
    from public.upload_sessions us
    join public.pre_applications pa on pa.upload_session_id = us.id
    where us.token_hash = p_token_hash;
  if found then
    if v_existing_agent is distinct from v_agent or v_existing_store is distinct from v_store.id
      then return jsonb_build_object('error', 'submission_conflict'); end if;
    if v_expires_at <= now() then return jsonb_build_object('error', 'submission_expired'); end if;
    if v_existing_fingerprint is not null and v_existing_fingerprint is distinct from v_fingerprint then return jsonb_build_object('error', 'submission_conflict'); end if;
    return jsonb_build_object('id', v_existing_id, 'store_name', v_store.name);
  end if;

  v_result := private.insert_pre_application(p_slug, p_data, p_token_hash, v_agent);
  if v_result ? 'id' then
    update public.upload_sessions us set submission_fingerprint = v_fingerprint
      where us.token_hash = p_token_hash and us.created_by = v_agent and exists (
        select 1 from public.pre_applications pa where pa.upload_session_id = us.id and pa.id = (v_result ->> 'id')::uuid
      );
  end if;
  return v_result;
end;
$$;
revoke all on function public.submit_field_pre_application(text, jsonb, text) from public, anon;
grant execute on function public.submit_field_pre_application(text, jsonb, text) to authenticated;

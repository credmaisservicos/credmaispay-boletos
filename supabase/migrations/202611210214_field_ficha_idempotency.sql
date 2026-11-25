-- Recover the same upload link when a street agent retries after an ambiguous response.
create or replace function public.submit_field_pre_application(p_slug text, p_data jsonb, p_token_hash text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_agent uuid := (select private.current_field_agent());
  v_store public.stores;
  v_existing_id uuid;
  v_existing_store uuid;
  v_existing_agent uuid;
  v_expires_at timestamptz;
begin
  if v_agent is null then raise exception 'field agent required' using errcode = '42501'; end if;
  if coalesce((p_data ->> 'consent')::boolean, false) is not true then raise exception 'consent required' using errcode = '22023'; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;
  select * into v_store from public.stores where slug = lower(p_slug) and active;
  if not found then return jsonb_build_object('error', 'store_not_found'); end if;

  perform pg_advisory_xact_lock(hashtextextended(p_token_hash, 0));
  select pa.id, pa.store_id, us.created_by, us.expires_at into v_existing_id, v_existing_store, v_existing_agent, v_expires_at
    from public.upload_sessions us
    join public.pre_applications pa on pa.upload_session_id = us.id
    where us.token_hash = p_token_hash;
  if found then
    if v_existing_agent is distinct from v_agent or v_existing_store is distinct from v_store.id then
      return jsonb_build_object('error', 'submission_conflict');
    end if;
    if v_expires_at <= now() then return jsonb_build_object('error', 'submission_expired'); end if;
    return jsonb_build_object('id', v_existing_id, 'store_name', v_store.name);
  end if;

  return private.insert_pre_application(p_slug, p_data, p_token_hash, v_agent);
end;
$$;
revoke all on function public.submit_field_pre_application(text, jsonb, text) from public, anon;
grant execute on function public.submit_field_pre_application(text, jsonb, text) to authenticated;

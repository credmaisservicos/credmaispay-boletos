-- A crashed compare can be retried after the worker timeout; old claims cannot finish a newer attempt.
alter table public.application_identity_checks add column if not exists lease_expires_at timestamptz;
update public.application_identity_checks set lease_expires_at = now() + interval '160 seconds'
where status = 'processing' and lease_expires_at is null;

create or replace function public.identity_capture_info(p_token_hash text)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare v public.application_identity_checks; v_store text;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  select * into v from public.application_identity_checks where token_hash = p_token_hash;
  if not found then return null; end if;
  if v.status = 'pending' and v.expires_at <= now() then
    update public.application_identity_checks set status = 'expired', finished_at = now(), lease_expires_at = null where id = v.id returning * into v;
  elsif v.status = 'processing' and coalesce(v.lease_expires_at, '-infinity'::timestamptz) <= now()
    and (v.attempts >= 3 or v.expires_at <= now()) then
    update public.application_identity_checks set status = case when expires_at <= now() then 'expired' else 'inconclusive' end,
      finished_at = now(), lease_expires_at = null, result = jsonb_build_object('reason', 'servico_indisponivel')
    where id = v.id returning * into v;
  end if;
  select name into v_store from public.stores where id = v.store_id;
  return jsonb_build_object('state', case
      when v.status = 'pending' and v.expires_at > now() then 'open'
      when v.status = 'processing' and coalesce(v.lease_expires_at, '-infinity'::timestamptz) <= now() and v.attempts < 3 and v.expires_at > now() then 'open'
      when v.status = 'processing' then 'processing' else 'closed' end,
    'expires_at', v.expires_at, 'store_name', v_store);
end; $$;
revoke all on function public.identity_capture_info(text) from public, anon, authenticated;
grant execute on function public.identity_capture_info(text) to service_role;

create function public.claim_identity_capture(p_token_hash text, p_consent boolean, p_lease_ms integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.application_identity_checks; v_doc public.application_documents;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_consent is not true then return jsonb_build_object('error', 'consent_required'); end if;
  if p_lease_ms is null or p_lease_ms not between 130000 and 300000 then raise exception 'invalid capture lease' using errcode = '22023'; end if;
  update public.application_identity_checks set status = 'processing', attempts = attempts + 1, consent_at = now(),
    lease_expires_at = now() + p_lease_ms * interval '1 millisecond'
  where token_hash = p_token_hash and expires_at > now() and attempts < 3
    and (status = 'pending' or (status = 'processing' and coalesce(lease_expires_at, '-infinity'::timestamptz) <= now()))
  returning * into v;
  if not found then
    update public.application_identity_checks set status = 'expired', finished_at = now(), lease_expires_at = null
      where token_hash = p_token_hash and status = 'pending' and expires_at <= now();
    update public.application_identity_checks set status = case when expires_at <= now() then 'expired' else 'inconclusive' end,
      finished_at = now(), lease_expires_at = null, result = jsonb_build_object('reason', 'servico_indisponivel')
    where token_hash = p_token_hash and status = 'processing'
      and coalesce(lease_expires_at, '-infinity'::timestamptz) <= now() and (attempts >= 3 or expires_at <= now());
    return jsonb_build_object('error', 'closed');
  end if;
  select * into v_doc from public.application_documents
  where application_id = v.application_id and store_id = v.store_id and document_type = 'identity' and active and mime_type in ('image/jpeg', 'image/png')
  order by created_at desc limit 1;
  if not found then
    update public.application_identity_checks set status = 'inconclusive', finished_at = now(), lease_expires_at = null,
      result = jsonb_build_object('reason', 'documento_ausente') where id = v.id;
    return jsonb_build_object('error', 'no_document');
  end if;
  return jsonb_build_object('id', v.id, 'attempts', v.attempts, 'application_id', v.application_id, 'store_id', v.store_id,
    'document_id', v_doc.id, 'document_path', v_doc.object_path);
end; $$;
revoke all on function public.claim_identity_capture(text, boolean, integer) from public, anon, authenticated;
grant execute on function public.claim_identity_capture(text, boolean, integer) to service_role;

-- Compatibility for an old app instance during rollout; its first claim remains bounded by the same lease.
create or replace function public.claim_identity_capture(p_token_hash text, p_consent boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  return public.claim_identity_capture(p_token_hash, p_consent, 160000);
end; $$;
revoke all on function public.claim_identity_capture(text, boolean) from public, anon, authenticated;
grant execute on function public.claim_identity_capture(text, boolean) to service_role;

create function public.renew_identity_capture_lease(p_id uuid, p_attempt integer, p_lease_ms integer)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_lease_ms is null or p_lease_ms not between 130000 and 300000 then raise exception 'invalid capture lease' using errcode = '22023'; end if;
  update public.application_identity_checks set lease_expires_at = now() + p_lease_ms * interval '1 millisecond'
  where id = p_id and attempts = p_attempt and status = 'processing' and lease_expires_at > now() and expires_at > now();
  return found;
end; $$;
revoke all on function public.renew_identity_capture_lease(uuid, integer, integer) from public, anon, authenticated;
grant execute on function public.renew_identity_capture_lease(uuid, integer, integer) to service_role;

create function public.finish_identity_capture(p_id uuid, p_attempt integer, p_status text, p_result jsonb, p_provider_ref text)
returns void language plpgsql security definer set search_path = '' as $$
declare v public.application_identity_checks;
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_status not in ('verified', 'failed', 'inconclusive') then raise exception 'invalid status' using errcode = '22023'; end if;
  update public.application_identity_checks set status = p_status, result = coalesce(p_result, '{}'::jsonb), provider_ref = p_provider_ref,
    finished_at = now(), lease_expires_at = null
  where id = p_id and attempts = p_attempt and status = 'processing' and lease_expires_at > now() returning * into v;
  if not found then raise exception 'capture claim is no longer current' using errcode = '55000'; end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v.store_id, v.application_id, null, 'identity.checked', jsonb_build_object('check_id', v.id, 'status', p_status));
end; $$;
revoke all on function public.finish_identity_capture(uuid, integer, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.finish_identity_capture(uuid, integer, text, jsonb, text) to service_role;

-- Legacy callers may only finish attempt one; a stale request can never overwrite a recovered attempt.
create or replace function public.finish_identity_capture(p_id uuid, p_status text, p_result jsonb, p_provider_ref text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform public.finish_identity_capture(p_id, 1, p_status, p_result, p_provider_ref);
end; $$;
revoke all on function public.finish_identity_capture(uuid, text, jsonb, text) from public, anon, authenticated;
grant execute on function public.finish_identity_capture(uuid, text, jsonb, text) to service_role;

create function public.release_identity_capture(p_id uuid, p_attempt integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.application_identity_checks set status = case when attempts >= 3 or expires_at <= now() then 'inconclusive' else 'pending' end,
    finished_at = case when attempts >= 3 or expires_at <= now() then now() end,
    lease_expires_at = null,
    result = case when attempts >= 3 or expires_at <= now() then jsonb_build_object('reason', 'servico_indisponivel') else result end
  where id = p_id and attempts = p_attempt and status = 'processing';
end; $$;
revoke all on function public.release_identity_capture(uuid, integer) from public, anon, authenticated;
grant execute on function public.release_identity_capture(uuid, integer) to service_role;

-- Old releases can free only their original claim; retries use the attempt-aware RPC above.
create or replace function public.release_identity_capture(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) <> 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  perform public.release_identity_capture(p_id, 1);
end; $$;
revoke all on function public.release_identity_capture(uuid) from public, anon, authenticated;
grant execute on function public.release_identity_capture(uuid) to service_role;

notify pgrst, 'reload schema';

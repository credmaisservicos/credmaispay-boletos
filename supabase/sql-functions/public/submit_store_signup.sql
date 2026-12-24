CREATE OR REPLACE FUNCTION public.submit_store_signup(p_token text, p_data jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_invite public.store_signup_invites;
  v_id uuid;
  v_upload_id uuid;
  v_document_path text := coalesce(p_data ->> 'cnpj_card_object_path', '');
  v_data jsonb;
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
  if v_invite.target_email is not null and lower(trim(p_data ->> 'responsible_email')) is distinct from v_invite.target_email then
    raise exception 'invite email mismatch' using errcode = '22023';
  end if;
  v_data := p_data || jsonb_build_object('segment', coalesce(v_invite.segment, 'otica'), 'segment_other', coalesce(v_invite.segment_other, ''));
  if v_invite.parent_store_id is not null then v_data := v_data - 'payout_pix_key' - 'payout_pix_key_type'; end if;
  if not private.valid_store_signup_identity(v_data) then raise exception 'invalid identity' using errcode = '22023'; end if;
  if coalesce(v_data ->> 'person_type', 'pj') = 'pj' then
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
  insert into public.store_signup_requests (invite_id, data) values (v_invite.id, v_data) returning id into v_id;
  delete from public.store_signup_document_uploads where id = v_upload_id;
  insert into public.audit_events (event_type, details)
  values ('store.signup_submitted', jsonb_build_object('request_id', v_id, 'name', v_data ->> 'name'));
  perform private.notify_operator_admins(null, null, null, 'store.signup_submitted', '/operador/lojas/cadastros',
    jsonb_build_object('name', v_data ->> 'name'));
  return v_id;
end; $_$;

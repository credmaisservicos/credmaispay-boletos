CREATE OR REPLACE FUNCTION public.submit_store_signup_public(p_data jsonb, p_reservation_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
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
end; $_$;

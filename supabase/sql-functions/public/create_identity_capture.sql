CREATE OR REPLACE FUNCTION public.create_identity_capture(p_application_id uuid, p_token_hash text) RETURNS timestamp with time zone
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
declare
  v_app public.applications;
  v_expires timestamptz := now() + interval '30 minutes';
  v_store uuid := (select private.current_store_id());
begin
  select * into v_app from public.applications where id = p_application_id for update;
  if not found then raise exception 'application not found' using errcode = 'P0002'; end if;
  if not ((select private.operator_can('credit'))
    or (v_store is not null and v_store = v_app.store_id and (select private.store_can('propostas_ler'))
      and (select private.store_can('documentos_ler')) and (select private.store_can('propostas_complementar'))
      and (select private.can_see_application(p_application_id)))) then
    raise exception 'access denied' using errcode = '42501';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'invalid token' using errcode = '22023'; end if;
  if v_app.status not in ('submitted', 'in_review', 'needs_information') then raise exception 'application not open' using errcode = '55000'; end if;
  if not exists (select 1 from public.application_documents where application_id = p_application_id and document_type = 'identity' and active and mime_type in ('image/jpeg', 'image/png')) then
    raise exception 'identity document missing' using errcode = '55000';
  end if;
  update public.application_identity_checks set status = 'expired', finished_at = now()
  where application_id = p_application_id and status in ('pending', 'processing');
  insert into public.application_identity_checks (application_id, store_id, provider, status, token_hash, expires_at, created_by)
  values (p_application_id, v_app.store_id, 'vision-local', 'pending', p_token_hash, v_expires, (select auth.uid()));
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_app.store_id, p_application_id, (select auth.uid()), 'identity.capture_created', jsonb_build_object('expires_at', v_expires));
  return v_expires;
end; $_$;

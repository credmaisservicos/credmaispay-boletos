-- Request idempotency, closed operator purpose list, audited bureau access and one provider submission per consultation.

alter table public.bureau_consultations
  add column provider_request_started_at timestamptz;

alter table public.bureau_consultations
  add constraint bureau_consultations_purpose_allowed
  check (purpose is null or purpose in (
    'Análise de crédito de cliente',
    'Análise de cadastro de loja',
    'Cobrança e localização de devedor',
    'Prevenção à fraude'
  )) not valid;

create table private.bureau_consultation_requests (
  request_nonce uuid primary key,
  actor_id uuid not null references auth.users(id),
  flow text not null check (flow in ('store', 'application', 'free')),
  fingerprint text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  consultation_id uuid references public.bureau_consultations(id),
  created_at timestamptz not null default now()
);
alter table private.bureau_consultation_requests enable row level security;
revoke all on private.bureau_consultation_requests from public, anon, authenticated, service_role;

create function private.claim_bureau_consultation_request(p_nonce uuid, p_flow text, p_arguments jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := (select auth.uid());
  v_fingerprint text;
  v_request private.bureau_consultation_requests;
begin
  if p_nonce is null or p_flow not in ('store', 'application', 'free') or p_arguments is null or v_actor is null then
    raise exception 'request_nonce_obrigatorio' using errcode = '22023';
  end if;
  v_fingerprint := encode(extensions.digest(convert_to(p_arguments::text, 'UTF8'), 'sha256'), 'hex');
  insert into private.bureau_consultation_requests (request_nonce, actor_id, flow, fingerprint)
  values (p_nonce, v_actor, p_flow, v_fingerprint)
  on conflict (request_nonce) do nothing;
  if found then return null; end if;

  select * into v_request from private.bureau_consultation_requests where request_nonce = p_nonce for update;
  if not found then raise exception 'request_nonce_indisponivel' using errcode = '40001'; end if;
  if v_request.actor_id <> v_actor or v_request.flow <> p_flow or v_request.fingerprint <> v_fingerprint then
    raise exception 'nonce_reutilizada' using errcode = '22023';
  end if;
  if v_request.consultation_id is null then raise exception 'request_nonce_indisponivel' using errcode = '40001'; end if;
  return v_request.consultation_id;
end; $$;
revoke all on function private.claim_bureau_consultation_request(uuid, text, jsonb) from public, anon, authenticated, service_role;

create function private.finish_bureau_consultation_request(p_nonce uuid, p_consultation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update private.bureau_consultation_requests set consultation_id = p_consultation_id
  where request_nonce = p_nonce and actor_id = (select auth.uid()) and consultation_id is null;
  if not found then raise exception 'request_nonce_indisponivel' using errcode = '40001'; end if;
end; $$;
revoke all on function private.finish_bureau_consultation_request(uuid, uuid) from public, anon, authenticated, service_role;

create function public.start_store_consultation(
  p_request_nonce uuid, p_document text, p_items text[], p_cep text, p_consent boolean, p_fresh boolean default false
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_existing uuid;
begin
  if not (select private.store_can('consultas')) then raise exception 'store access required' using errcode = '42501'; end if;
  v_existing := private.claim_bureau_consultation_request(p_request_nonce, 'store', jsonb_build_object(
    'store_id', (select private.current_store_id()), 'document', p_document, 'items', p_items, 'cep', p_cep, 'consent', p_consent, 'fresh', p_fresh
  ));
  if v_existing is not null then return v_existing; end if;
  v_id := public.start_store_consultation(p_document, p_items, p_cep, p_consent, p_fresh);
  perform private.finish_bureau_consultation_request(p_request_nonce, v_id);
  return v_id;
end; $$;
revoke all on function public.start_store_consultation(uuid, text, text[], text, boolean, boolean) from public, anon;
grant execute on function public.start_store_consultation(uuid, text, text[], text, boolean, boolean) to authenticated;
revoke all on function public.start_store_consultation(text, text[], text, boolean, boolean) from public, anon, authenticated;

create function public.start_operator_consultation(
  p_request_nonce uuid, p_application_id uuid, p_items text[], p_fresh boolean default false
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_existing uuid;
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  v_existing := private.claim_bureau_consultation_request(p_request_nonce, 'application', jsonb_build_object(
    'application_id', p_application_id, 'items', p_items, 'fresh', p_fresh
  ));
  if v_existing is not null then return v_existing; end if;
  v_id := public.start_operator_consultation(p_application_id, p_items, p_fresh);
  perform private.finish_bureau_consultation_request(p_request_nonce, v_id);
  return v_id;
end; $$;
revoke all on function public.start_operator_consultation(uuid, uuid, text[], boolean) from public, anon;
grant execute on function public.start_operator_consultation(uuid, uuid, text[], boolean) to authenticated;
revoke all on function public.start_operator_consultation(uuid, text[], boolean) from public, anon, authenticated;

create function public.start_operator_free_consultation(
  p_request_nonce uuid, p_document text, p_items text[], p_cep text, p_purpose text, p_consent boolean, p_fresh boolean default false
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_existing uuid; v_purpose text := nullif(left(trim(coalesce(p_purpose, '')), 200), '');
begin
  if not (select private.operator_can('credit')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if v_purpose is null or v_purpose not in (
    'Análise de crédito de cliente',
    'Análise de cadastro de loja',
    'Cobrança e localização de devedor',
    'Prevenção à fraude'
  ) then raise exception 'finalidade_invalida' using errcode = '22023'; end if;
  v_existing := private.claim_bureau_consultation_request(p_request_nonce, 'free', jsonb_build_object(
    'document', p_document, 'items', p_items, 'cep', p_cep, 'purpose', p_purpose, 'consent', p_consent, 'fresh', p_fresh
  ));
  if v_existing is not null then return v_existing; end if;
  v_id := public.start_operator_free_consultation(p_document, p_items, p_cep, v_purpose, p_consent, p_fresh);
  perform private.finish_bureau_consultation_request(p_request_nonce, v_id);
  return v_id;
end; $$;
revoke all on function public.start_operator_free_consultation(uuid, text, text[], text, text, boolean, boolean) from public, anon;
grant execute on function public.start_operator_free_consultation(uuid, text, text[], text, text, boolean, boolean) to authenticated;
revoke all on function public.start_operator_free_consultation(text, text[], text, text, boolean, boolean) from public, anon, authenticated;

create function public.audit_bureau_consultation_access(p_consultation_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_consultation public.bureau_consultations;
begin
  if (select auth.uid()) is null then raise exception 'authentication required' using errcode = '42501'; end if;
  select * into v_consultation from public.bureau_consultations where id = p_consultation_id;
  if not found then raise exception 'consultation not found' using errcode = 'P0002'; end if;
  if not (select private.is_operator()) and (
    v_consultation.store_id is distinct from (select private.current_store_id())
    or not ((select private.store_can('vender')) or (select private.store_can('financeiro')))
  ) then raise exception 'consultation access denied' using errcode = '42501'; end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_consultation.store_id, v_consultation.application_id, (select auth.uid()), 'bureau.result_accessed',
    jsonb_build_object('consultation_id', v_consultation.id, 'source', v_consultation.source));
end; $$;
revoke all on function public.audit_bureau_consultation_access(uuid) from public, anon;
grant execute on function public.audit_bureau_consultation_access(uuid) to authenticated;

create function public.claim_bureau_consultation_submission(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  update public.bureau_consultations set provider_request_started_at = clock_timestamp()
  where id = p_id and status = 'processando' and provider_id is null and reused_from is null and provider_request_started_at is null;
  return found;
end; $$;
revoke all on function public.claim_bureau_consultation_submission(uuid) from public, anon, authenticated;
grant execute on function public.claim_bureau_consultation_submission(uuid) to service_role;

create or replace function public.attach_consultation_provider(p_id uuid, p_provider_id text, p_sandbox boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then raise exception 'service role required' using errcode = '42501'; end if;
  if p_provider_id is null or length(p_provider_id) > 120 then raise exception 'invalid provider id' using errcode = '22023'; end if;
  update public.bureau_consultations set provider_id = p_provider_id, sandbox = coalesce(p_sandbox, false)
  where id = p_id and status = 'processando' and provider_id is null and provider_request_started_at is not null;
  if not found then raise exception 'consultation not claimed or pending' using errcode = '22023'; end if;
end; $$;
revoke all on function public.attach_consultation_provider(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.attach_consultation_provider(uuid, text, boolean) to service_role;

-- Preserve charges when the bureau may have accepted a request but the app did
-- not receive a usable response. A named provider request can still be polled;
-- an unknown request stays open until an operator reconciles it.

create function public.mark_bureau_submission_uncertain(
  p_id uuid, p_provider_id text default null, p_sandbox boolean default false
)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.role()) is distinct from 'service_role' then
    raise exception 'service role required' using errcode = '42501';
  end if;
  if p_provider_id is not null and length(p_provider_id) not between 1 and 120 then
    raise exception 'invalid provider id' using errcode = '22023';
  end if;
  update public.bureau_consultations
  set provider_id = coalesce(provider_id, p_provider_id),
      sandbox = case when p_provider_id is null then sandbox else p_sandbox end,
      error_code = 'provider_submission_uncertain'
  where id = p_id and status = 'processando' and provider_request_started_at is not null
    and (provider_id is null or provider_id is not distinct from p_provider_id);
  return found;
end;
$$;
revoke all on function public.mark_bureau_submission_uncertain(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.mark_bureau_submission_uncertain(uuid, text, boolean) to service_role;

-- Keep audit attribution precise for full-page results, embedded results, and PDFs.
create function public.audit_bureau_consultation_access_v2(p_consultation_id uuid, p_access_type text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_consultation public.bureau_consultations;
begin
  if (select auth.uid()) is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_access_type not in ('view', 'pdf_download') then raise exception 'invalid access type' using errcode = '22023'; end if;
  select * into v_consultation from public.bureau_consultations where id = p_consultation_id;
  if not found then raise exception 'consultation not found' using errcode = 'P0002'; end if;
  if not (select private.is_operator()) and (
    v_consultation.store_id is distinct from (select private.current_store_id())
    or not ((select private.store_can('vender')) or (select private.store_can('financeiro')))
  ) then raise exception 'consultation access denied' using errcode = '42501'; end if;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (
    v_consultation.store_id, v_consultation.application_id, (select auth.uid()),
    case when p_access_type = 'pdf_download' then 'bureau.pdf_downloaded' else 'bureau.result_accessed' end,
    jsonb_build_object('consultation_id', v_consultation.id, 'source', v_consultation.source, 'access_type', p_access_type)
  );
end;
$$;
revoke all on function public.audit_bureau_consultation_access_v2(uuid, text) from public, anon;
grant execute on function public.audit_bureau_consultation_access_v2(uuid, text) to authenticated;

-- Results are not directly selectable through PostgREST. The only app read path
-- records the access and returns the result in the same database transaction.
revoke select on public.bureau_consultations from authenticated;
grant select (
  id, store_id, application_id, requested_by, source, document_type, document, cep, items, item_prices,
  provider_id, status, provider_cost_cents, charged_cents, refunded_cents, error_code, sandbox, consent_at,
  created_at, finished_at, purpose, reused_from, cached_at, provider_ref, provider_request_started_at
) on public.bureau_consultations to authenticated;

create function public.get_bureau_consultation_result(p_consultation_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_results jsonb; v_status text;
begin
  perform public.audit_bureau_consultation_access_v2(p_consultation_id, 'view');
  select results, status into v_results, v_status from public.bureau_consultations where id = p_consultation_id;
  if v_status <> 'concluido' then return null; end if;
  return v_results;
end;
$$;
revoke all on function public.get_bureau_consultation_result(uuid) from public, anon;
grant execute on function public.get_bureau_consultation_result(uuid) to authenticated;

-- An administrator must verify the provider portal before resolving an unknown
-- outcome. Attach the provider id to resume polling, or confirm a non-submission
-- before refunding the store's reserved credit.
create function public.resolve_bureau_submission_uncertain(
  p_id uuid, p_resolution text, p_provider_id text default null, p_sandbox boolean default false, p_confirm boolean default false
)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.bureau_consultations; v_refund bigint;
begin
  if (select auth.uid()) is null or not (select private.operator_can('admin')) then
    raise exception 'operator admin required' using errcode = '42501';
  end if;
  select * into v_row from public.bureau_consultations where id = p_id for update;
  if not found or v_row.status <> 'processando' or v_row.error_code <> 'provider_submission_uncertain' then
    raise exception 'consultation is not awaiting reconciliation' using errcode = '22023';
  end if;

  if p_resolution = 'provider_id' then
    if p_provider_id is null or length(p_provider_id) not between 1 and 120 then
      raise exception 'provider id required' using errcode = '22023';
    end if;
    update public.bureau_consultations set provider_id = p_provider_id, sandbox = p_sandbox, error_code = null
    where id = p_id;
  elsif p_resolution = 'confirmed_not_submitted' then
    if p_confirm is not true then raise exception 'explicit confirmation required' using errcode = '22023'; end if;
    v_refund := case when v_row.source = 'store' then greatest(0, v_row.charged_cents - v_row.refunded_cents) else 0 end;
    update public.bureau_consultations set status = 'erro', results = null, refunded_cents = v_row.refunded_cents + v_refund,
      error_code = 'confirmed_not_submitted', finished_at = now()
    where id = p_id;
    if v_refund > 0 then
      perform private.store_credit_move(v_row.store_id, 'estorno', v_refund, p_id, null, null, (select auth.uid()));
    end if;
  else
    raise exception 'invalid reconciliation' using errcode = '22023';
  end if;

  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_row.store_id, v_row.application_id, (select auth.uid()), 'bureau.submission_reconciled',
    jsonb_build_object('consultation_id', v_row.id, 'resolution', p_resolution, 'sandbox', case when p_resolution = 'provider_id' then p_sandbox else null end));
end;
$$;
revoke all on function public.resolve_bureau_submission_uncertain(uuid, text, text, boolean, boolean) from public, anon;
grant execute on function public.resolve_bureau_submission_uncertain(uuid, text, text, boolean, boolean) to authenticated;

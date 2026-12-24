CREATE OR REPLACE FUNCTION public.resolve_bureau_submission_uncertain(p_id uuid, p_resolution text, p_provider_id text DEFAULT NULL::text, p_sandbox boolean DEFAULT false, p_confirm boolean DEFAULT false) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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

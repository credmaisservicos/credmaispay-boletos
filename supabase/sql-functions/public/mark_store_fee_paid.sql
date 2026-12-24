CREATE OR REPLACE FUNCTION public.mark_store_fee_paid(p_fee_id uuid, p_paid_on date, p_note text DEFAULT NULL::text, p_request_id uuid DEFAULT NULL::uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_review text;
  v_fee public.store_fees;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if p_paid_on is null or p_paid_on > v_today or p_paid_on < v_today - 365 or length(coalesce(p_note, '')) > 300 then
    raise exception 'invalid payment date or note' using errcode = '22023';
  end if;
  select * into v_fee from public.store_fees where id = p_fee_id for update;
  if not found or v_fee.status <> 'open' then raise exception 'fee not open' using errcode = '22023'; end if;
  v_review:=private.review_dual_approval('store_fee_manual',v_fee.id,v_fee.store_id,v_fee.amount_cents,
    jsonb_build_object('paid_on',p_paid_on,'note',nullif(trim(p_note),''),'reference_month',v_fee.reference_month,'kind',v_fee.kind),p_request_id);
  if v_review<>'approved' then return v_review; end if;
  update public.store_fees
  set status = 'paid', paid_at = (p_paid_on + time '12:00') at time zone 'America/Sao_Paulo', paid_method = 'manual', note = nullif(trim(p_note), '')
  where id = v_fee.id;
  insert into public.audit_events (store_id, actor_id, event_type, details)
  values (v_fee.store_id, (select auth.uid()), 'fee.paid_manual', jsonb_build_object('fee_id', v_fee.id, 'reference_month', v_fee.reference_month, 'paid_on', p_paid_on, 'note', nullif(trim(p_note), '')));
  return 'approved';
end;
$$;

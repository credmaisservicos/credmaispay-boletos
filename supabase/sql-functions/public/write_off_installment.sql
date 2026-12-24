CREATE OR REPLACE FUNCTION public.write_off_installment(p_installment_id uuid, p_reason text, p_request_id uuid DEFAULT NULL::uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_review text; v_installment public.installments; v_application_id uuid; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if not (select private.recent_mfa(300)) then raise exception 'recent mfa required' using errcode='28000'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.status in ('paid', 'cancelled') or v_installment.written_off_at is not null then raise exception 'installment closed or already written off' using errcode = '22023'; end if;
  if v_installment.due_on > v_today - 90 then raise exception 'installment must be 90 days overdue' using errcode = '22023'; end if;
  select application_id into v_application_id from public.sales where id = v_installment.sale_id;
  v_review:=private.review_dual_approval('installment_loss',v_installment.id,v_installment.store_id,v_installment.amount_cents,
    jsonb_build_object('reason',trim(p_reason),'due_on',v_installment.due_on,
      'application_id',v_application_id,'installment_number',v_installment.installment_number),p_request_id);
  if v_review<>'approved' then return v_review; end if;
  update public.installments set written_off_at = now(), write_off_reason = trim(p_reason) where id = v_installment.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'installment.written_off',
    jsonb_build_object('reason', trim(p_reason), 'installment_id', v_installment.id, 'installment_number', v_installment.installment_number, 'amount_cents', v_installment.amount_cents));
  return 'approved';
end $$;

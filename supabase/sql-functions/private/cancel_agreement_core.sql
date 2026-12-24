CREATE OR REPLACE FUNCTION private.cancel_agreement_core(p_agreement_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
  v_agreement public.agreements;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(coalesce(trim(p_reason), '')) not between 3 and 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_agreement from public.agreements where id = p_agreement_id for update;
  if not found or v_agreement.status <> 'active' then raise exception 'agreement not active' using errcode = '22023'; end if;
  if exists (select 1 from public.agreement_installments where agreement_id = v_agreement.id and status = 'paid') then
    raise exception 'agreement has paid installments' using errcode = '22023';
  end if;
  update public.agreement_installments set status = 'cancelled' where agreement_id = v_agreement.id and status = 'open';
  update public.installments i set status = it.previous_status, agreement_id = null
  from public.agreement_items it where it.agreement_id = v_agreement.id and it.installment_id = i.id;
  update public.agreements set status = 'cancelled', cancelled_at = now() where id = v_agreement.id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  select v_agreement.store_id, s.application_id, (select auth.uid()), 'agreement.cancelled',
    jsonb_build_object('agreement_id', v_agreement.id, 'reason', trim(p_reason))
  from public.sales s where s.id = v_agreement.sale_id;
end;
$$;

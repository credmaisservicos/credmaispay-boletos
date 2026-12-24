CREATE OR REPLACE FUNCTION public.reverse_installment_write_off(p_installment_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare v_installment public.installments; v_application_id uuid;
begin
  if not (select private.operator_can('finance')) then raise exception 'operator access required' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 or length(p_reason) > 300 then raise exception 'reason required' using errcode = '22023'; end if;
  select * into v_installment from public.installments where id = p_installment_id for update;
  if not found then raise exception 'installment not found' using errcode = 'P0002'; end if;
  if v_installment.written_off_at is null or v_installment.status in ('paid', 'cancelled') then
    raise exception 'installment not written off or already closed' using errcode = '22023';
  end if;
  update public.installments set written_off_at = null, write_off_reason = null where id = v_installment.id;
  select application_id into v_application_id from public.sales where id = v_installment.sale_id;
  insert into public.audit_events (store_id, application_id, actor_id, event_type, details)
  values (v_installment.store_id, v_application_id, (select auth.uid()), 'installment.write_off_reversed',
    jsonb_build_object('installment_id', v_installment.id, 'installment_number', v_installment.installment_number,
      'amount_cents', v_installment.amount_cents, 'written_off_at', v_installment.written_off_at,
      'write_off_reason', v_installment.write_off_reason, 'reason', trim(p_reason)));
end $$;
